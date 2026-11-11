import { tool } from 'ai';
import { z } from 'zod';
import {
  DEFAULT_SHARE_MIME_TYPE,
  MAX_SHARE_BYTES,
  SCREENSHOT_FILE_NAME,
  SCREENSHOT_MIME_TYPE,
  fileNameFromPath,
  formatByteSize,
  inferMimeType,
  isCapturableUrl,
  type SharedFileDescriptor,
} from './attachments';
import type { MachineHandle } from './client.server';
import { readSandboxConfig } from './config';
import { isSandboxFailure, sandboxFailure, type SandboxFailure } from './errors';
import { SANDBOX_HOME, firstLine, resolveSandboxPath, truncateOutput } from './paths';
import { getComputer } from './service.server';
import type { ComputerScope } from './types';

/** Bytes the computer produced, ready to become a file on the message. */
export interface ShareFileRequest {
  bytes: Uint8Array;
  filename: string;
  metadata: Record<string, unknown>;
  mimeType: string;
  source: 'file' | 'screenshot';
}

export interface ComputerToolOptions {
  /**
   * Publishes produced bytes as a file the chat can show and returns the
   * descriptor the message carries. Files that hand something back are only
   * registered when this is supplied, so a chat that cannot store files never
   * offers the model a tool that would fail.
   */
  shareFile?: (file: ShareFileRequest) => Promise<SharedFileDescriptor | null>;
}

const SHARE_UNAVAILABLE = {
  error: 'Sharing files is not available in this chat.',
  errorCode: 'sharing_unavailable',
} as const;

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
export function createComputerTools(
  scope: ComputerScope,
  options: ComputerToolOptions = {},
) {
  const config = readSandboxConfig();
  const shareFile = options.shareFile;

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
      execute: async (
        { command, timeout_seconds }: { command: string; timeout_seconds?: number },
        { abortSignal }: { abortSignal?: AbortSignal },
      ) =>
        withMachine(async (machine) => {
          const timeoutMs = Math.min(
            (timeout_seconds ?? Math.round(config.commandTimeoutMs / 1_000)) * 1_000,
            600_000,
          );
          try {
            const result = await machine.commands.run(command, {
              cwd: '/data/home',
              timeoutMs,
              // Stopping the turn closes the exec request, which kills the
              // command in the sandbox instead of letting it run out its clock.
              ...(abortSignal ? { signal: abortSignal } : {}),
            });
            return finishRun(command, result);
          } catch (error) {
            if (abortSignal?.aborted) throw error;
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

    share_file: tool({
      description:
        'Share a file from your own computer into the chat, so the person can open or download it. Use it for anything they asked to see: a chart, a PDF, a CSV, an image. The file stays on the computer as well.',
      inputSchema: z.object({
        path: z.string().min(1).max(512).describe('The file to share, such as /data/home/report.pdf.'),
      }),
      execute: async ({ path }: { path: string }) => {
        const target = resolveSandboxPath(path);
        if (!target.ok) return { error: target.reason, path };
        if (!shareFile) return { path: target.path, ...SHARE_UNAVAILABLE };

        return withMachine(async (machine) => {
          try {
            // `stat` refuses a missing path by exiting non-zero, and the client
            // turns that into a thrown error, so the result is read either way.
            let statOutput: string;
            try {
              const stat = await machine.commands.run(
                `stat -c '%F|%s' -- ${JSON.stringify(target.path)}`,
                { cwd: SANDBOX_HOME, timeoutMs: 20_000 },
              );
              statOutput = stat.stdout.trim();
            } catch (error) {
              const result = readCommandResult(error);
              if (result) {
                return { error: 'There is no file at that path.', errorCode: 'file_not_found', path: target.path };
              }
              throw error;
            }

            const [kind, rawSize] = statOutput.split('|');
            if (!kind?.toLowerCase().includes('regular')) {
              return { error: 'That path is not a file.', errorCode: 'not_a_file', path: target.path };
            }

            const size = Number.parseInt(rawSize ?? '', 10);
            if (!Number.isSafeInteger(size) || size < 0) {
              return { error: 'That path is not a file.', errorCode: 'not_a_file', path: target.path };
            }
            if (size === 0) {
              return { error: 'That file is empty.', errorCode: 'empty_file', path: target.path };
            }
            if (size > MAX_SHARE_BYTES) {
              return {
                error: `That file is ${formatByteSize(size)} and a chat can take ${formatByteSize(MAX_SHARE_BYTES)}. Split it or trim it first.`,
                errorCode: 'file_too_large',
                path: target.path,
                size,
              };
            }

            const bytes = await machine.files.read(target.path, { format: 'bytes' });
            const name = fileNameFromPath(target.path);
            const descriptor = await shareFile({
              bytes,
              filename: name,
              metadata: { path: target.path, source: 'file' },
              mimeType: inferMimeType(name),
              source: 'file',
            });
            if (!descriptor) {
              return { error: 'The file could not be added to the chat.', errorCode: 'share_failed', path: target.path };
            }

            return {
              mimeType: descriptor.mimeType,
              name: descriptor.name,
              path: target.path,
              shared: true,
              size: descriptor.size,
            };
          } catch (error) {
            const failure = isSandboxFailure(error) ? error : sandboxFailure('computer_unavailable');
            return { path: target.path, ...failureResult(failure) };
          }
        });
      },
    }),

    screenshot: tool({
      description:
        'Take a screenshot and share it in the chat. Give a url to open that page in a browser on your computer and capture it; leave it out to capture your own desktop. Use it when the page needs your machine (a login, a click, filling something in) or to show what you are working on; for a public page that needs no interaction, the screenshotPage tool is faster and needs no computer.',
      inputSchema: z.object({
        height: z.number().int().min(240).max(1080).optional().describe('Capture height in pixels. Defaults to 800.'),
        url: z
          .string()
          .min(1)
          .max(2_000)
          .optional()
          .describe('An http or https page to capture. Omit it to capture the desktop instead.'),
        width: z.number().int().min(320).max(1920).optional().describe('Capture width in pixels. Defaults to 1280.'),
      }),
      execute: async ({ url, width, height }: { url?: string; width?: number; height?: number }) => {
        if (!shareFile) return { ...SHARE_UNAVAILABLE };
        if (url !== undefined && !isCapturableUrl(url)) {
          return { error: 'Only http and https pages can be captured.', errorCode: 'invalid_url', url };
        }

        const captureWidth = width ?? 1280;
        const captureHeight = height ?? 800;

        return withMachine(async (machine) => {
          try {
            const capture = url
              ? await capturePage(machine, url, captureWidth, captureHeight)
              : await captureDesktop(machine, captureWidth, captureHeight);
            if ('error' in capture) return capture;

            const descriptor = await shareFile({
              bytes: capture.bytes,
              filename: SCREENSHOT_FILE_NAME,
              metadata: url ? { source: 'page', url } : { source: 'desktop' },
              mimeType: SCREENSHOT_MIME_TYPE,
              source: 'screenshot',
            });
            if (!descriptor) {
              return { error: 'The screenshot could not be added to the chat.', errorCode: 'share_failed' };
            }

            return {
              height: captureHeight,
              mimeType: descriptor.mimeType,
              name: descriptor.name,
              shared: true,
              size: descriptor.size,
              source: url ? 'page' : 'desktop',
              url: url ?? null,
              width: captureWidth,
            };
          } catch (error) {
            const failure = isSandboxFailure(error) ? error : sandboxFailure('computer_unavailable');
            return { ...failureResult(failure) };
          }
        });
      },
    }),
  } as const;
}

interface CapturedImage {
  bytes: Uint8Array;
}

/**
 * Renders a page with the browser already installed on the machine and reads
 * the PNG back. The temporary file lives in /tmp and is removed either way, so
 * a turn that screenshots a dozen pages leaves nothing behind.
 */
async function capturePage(
  machine: MachineHandle,
  url: string,
  width: number,
  height: number,
): Promise<CapturedImage | { error: string; errorCode: string }> {
  const remotePath = `/tmp/paradox-screenshot-${Date.now().toString(36)}.png`;
  try {
    const result = await machine.commands.run(
      [
        'chromium',
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--virtual-time-budget=4000',
        `--window-size=${width},${height}`,
        `--screenshot=${JSON.stringify(remotePath)}`,
        JSON.stringify(url),
      ].join(' '),
      { cwd: SANDBOX_HOME, timeoutMs: 60_000 },
    );
    if (result.exitCode !== 0) {
      return {
        error: 'The page could not be rendered. Check the URL and try again.',
        errorCode: 'capture_failed',
      };
    }

    const bytes = await machine.files.read(remotePath, { format: 'bytes' });
    if (bytes.byteLength === 0) {
      return { error: 'The screenshot came back empty.', errorCode: 'capture_failed' };
    }
    return { bytes };
  } finally {
    await machine.commands
      .run(`rm -f -- ${JSON.stringify(remotePath)}`, { cwd: SANDBOX_HOME, timeoutMs: 15_000 })
      .catch(() => undefined);
  }
}

/** Captures the machine's own desktop, starting it when it is not running. */
async function captureDesktop(
  machine: MachineHandle,
  width: number,
  height: number,
): Promise<CapturedImage | { error: string; errorCode: string }> {
  const status = await machine.desktop.status();
  if (!status.running) {
    await machine.desktop.start({ width, height });
  }
  const bytes = await machine.desktop.screenshot();
  if (bytes.byteLength === 0) {
    return { error: 'The screenshot came back empty.', errorCode: 'capture_failed' };
  }
  return { bytes };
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
