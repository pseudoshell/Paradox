import { tool } from 'ai';
import { z } from 'zod';
import type { MachineHandle } from './client.server';
import { readSandboxConfig } from './config';
import { isSandboxFailure, sandboxFailure, type SandboxFailure } from './errors';
import { firstLine, resolveSandboxPath, truncateOutput } from './paths';
import { getComputer } from './service.server';
import type { ComputerScope } from './types';

interface CommandResultLike {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  truncated?: boolean;
}

function failureResult(failure: SandboxFailure) {
  return {
    error: failure.message,
    errorCode: failure.code,
    retryAfterSeconds: failure.retryAfterSeconds,
  };
}

function readCommandResult(error: unknown): CommandResultLike | null {
  const candidate = error as Partial<CommandResultLike> | null;
  if (!candidate || typeof candidate !== 'object') return null;
  if (typeof candidate.exitCode !== 'number' || typeof candidate.stdout !== 'string') return null;
  return {
    exitCode: candidate.exitCode,
    stderr: typeof candidate.stderr === 'string' ? candidate.stderr : '',
    stdout: candidate.stdout,
    timedOut: candidate.timedOut === true,
    truncated: candidate.truncated === true,
  };
}

/**
 * The tools that give a conversation a computer: a shell, a file tree, and
 * nothing else. Each call resolves the chat's machine first, so a failure to
 * reach it comes back as a result the model can read rather than a thrown
 * error that would end the turn.
 */
export function createComputerTools(scope: ComputerScope) {
  const config = readSandboxConfig();

  const withMachine = async <T>(
    operation: (machine: MachineHandle) => Promise<T>,
  ): Promise<T | ReturnType<typeof failureResult>> => {
    const computer = await getComputer(scope);
    if (!computer.ok) return failureResult(computer.failure);
    return operation(computer.machine);
  };

  return {
    run_code: tool({
      description:
        'Run a shell command on your own Linux computer and read its output. The computer keeps files between messages under /data/home. Use it to compute, to build files, to install a package, or to test code you wrote.',
      inputSchema: z.object({
        command: z.string().min(1).max(4_000).describe('The shell command to run. It runs through bash -lc.'),
        timeout_seconds: z
          .number()
          .int()
          .min(1)
          .max(600)
          .optional()
          .describe('How long to wait before giving up, in seconds. Defaults to 120.'),
      }),
      execute: async ({ command, timeout_seconds }: { command: string; timeout_seconds?: number }) =>
        withMachine(async (machine) => {
          const timeoutMs = Math.min(
            (timeout_seconds ?? Math.round(config.commandTimeoutMs / 1_000)) * 1_000,
            600_000,
          );
          try {
            const result = await machine.commands.run(command, {
              cwd: '/data/home',
              timeoutMs,
            });
            return finishRun(command, result);
          } catch (error) {
            const result = readCommandResult(error);
            if (result) return finishRun(command, result);
            const failure = isSandboxFailure(error)
              ? error
              : sandboxFailure('computer_unavailable');
            return { command, ...failureResult(failure) };
          }
        }),
    }),

    write_file: tool({
      description:
        'Write a text file on your own Linux computer. Parent directories are created. Paths are relative to /data/home unless you give an absolute path inside it.',
      inputSchema: z.object({
        content: z.string().max(200_000).describe('The file contents, as UTF-8 text.'),
        path: z.string().min(1).max(512).describe('Where to write, such as notes.md or /data/home/app/main.py.'),
      }),
      execute: async ({ content, path }: { content: string; path: string }) => {
        const target = resolveSandboxPath(path);
        if (!target.ok) return { error: target.reason, path };
        return withMachine(async (machine) => {
          try {
            const written = await machine.files.write(target.path, content);
            return {
              bytes: content.length,
              path: target.path,
              written: written?.path ?? target.path,
            };
          } catch (error) {
            const failure = isSandboxFailure(error) ? error : sandboxFailure('computer_unavailable');
            return { path: target.path, ...failureResult(failure) };
          }
        });
      },
    }),

    read_file: tool({
      description:
        'Read a text file from your own Linux computer. Paths are relative to /data/home unless you give an absolute path inside it.',
      inputSchema: z.object({
        max_bytes: z
          .number()
          .int()
          .min(1)
          .max(200_000)
          .optional()
          .describe('How much to read. Defaults to 20000.'),
        path: z.string().min(1).max(512).describe('The file to read, such as /data/home/report.csv.'),
      }),
      execute: async ({ path, max_bytes }: { path: string; max_bytes?: number }) => {
        const target = resolveSandboxPath(path);
        if (!target.ok) return { error: target.reason, path };
        return withMachine(async (machine) => {
          try {
            const text = await machine.files.read(target.path);
            const limited = truncateOutput(text, max_bytes ?? config.maxOutputChars);
            return { path: target.path, text: limited.text, truncated: limited.truncated };
          } catch (error) {
            const failure = isSandboxFailure(error) ? error : sandboxFailure('computer_unavailable');
            return { path: target.path, ...failureResult(failure) };
          }
        });
      },
    }),

    list_files: tool({
      description: 'List the files and folders in a directory on your own Linux computer.',
      inputSchema: z.object({
        path: z
          .string()
          .min(1)
          .max(512)
          .optional()
          .describe('The directory to list. Defaults to /data/home.'),
      }),
      execute: async ({ path }: { path?: string }) => {
        const target = resolveSandboxPath(path ?? '/data/home');
        if (!target.ok) return { error: target.reason, path };
        return withMachine(async (machine) => {
          try {
            const result = await machine.commands.run(
              `ls -1Ap --group-directories-first ${JSON.stringify(target.path)} | head -200`,
              { cwd: '/data/home', timeoutMs: 30_000 },
            );
            return { entries: result.stdout.split('\n').filter(Boolean), path: target.path };
          } catch (error) {
            const result = readCommandResult(error);
            if (result) return { entries: result.stdout.split('\n').filter(Boolean), path: target.path };
            const failure = isSandboxFailure(error) ? error : sandboxFailure('computer_unavailable');
            return { path: target.path, ...failureResult(failure) };
          }
        });
      },
    }),
  } as const;
}

function finishRun(command: string, result: CommandResultLike) {
  const config = readSandboxConfig();
  const stdout = truncateOutput(result.stdout, config.maxOutputChars);
  const stderr = truncateOutput(result.stderr, config.maxOutputChars);
  return {
    command: firstLine(command),
    exitCode: result.exitCode,
    stderr: stderr.text,
    stdout: stdout.text,
    timedOut: result.timedOut === true,
    truncated: stdout.truncated || stderr.truncated || result.truncated === true,
  };
}

export type ComputerTools = ReturnType<typeof createComputerTools>;
