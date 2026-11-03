import 'server-only';

import type { MachineHandle } from './client.server';
import { connectMachine, createMachine } from './client.server';
import { readSandboxConfig } from './config';
import { classifySandboxFailure, sandboxFailure, type SandboxFailure } from './errors';
import { decideProvision } from './provisioning';
import { chatSandboxRepository, type ChatSandboxRepository } from './repository.server';
import type { ComputerScope } from './types';

export type ComputerResult =
  | { ok: true; machine: MachineHandle }
  | { ok: false; failure: SandboxFailure };

function isMissingMachine(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'not_found';
}

const inFlight = new Map<string, Promise<ComputerResult>>();

/**
 * The machine for one chat: connect to the existing one, or create the first
 * one the workspace is allowed. Errors come back classified, never thrown, so
 * a tool always has something the model can read. Calls that arrive together
 * for the same chat share one provisioning, so a turn that runs several tools
 * at once cannot create two machines.
 */
export async function getComputer(
  scope: ComputerScope,
  repository: ChatSandboxRepository = chatSandboxRepository,
): Promise<ComputerResult> {
  const pending = inFlight.get(scope.chatId);
  if (pending) return pending;
  const attempt = provision(scope, repository).finally(() => {
    inFlight.delete(scope.chatId);
  });
  inFlight.set(scope.chatId, attempt);
  return attempt;
}

async function provision(
  scope: ComputerScope,
  repository: ChatSandboxRepository,
): Promise<ComputerResult> {
  const config = readSandboxConfig();

  // One machine shared by every chat, for the plans that allow exactly one. The
  // chat-to-machine rows only exist when each chat can own a machine.
  if (config.machineId) {
    try {
      return { ok: true, machine: await connectMachine(config.machineId) };
    } catch (error) {
      return { ok: false, failure: classifySandboxFailure(error) };
    }
  }

  const existing = await repository.find(scope.chatId);
  const decision = decideProvision({
    activeMachineCount: existing ? 1 : await repository.countActive(scope.workspaceId),
    existingMachineId: existing?.machineId ?? null,
    maxMachinesPerWorkspace: config.maxMachinesPerWorkspace,
  });

  if (decision === 'blocked') {
    return { ok: false, failure: sandboxFailure('computer_limit') };
  }

  if (decision === 'reuse' && existing) {
    try {
      const machine = await connectMachine(existing.machineId);
      await repository.touch(scope.chatId);
      return { ok: true, machine };
    } catch (error) {
      if (!isMissingMachine(error)) {
        return { ok: false, failure: classifySandboxFailure(error) };
      }
      await repository.retire(scope.chatId);
    }
  }

  try {
    const machine = await createMachine({ chatId: scope.chatId, workspaceId: scope.workspaceId });
    const saved = await repository.save({
      actorId: scope.actorId,
      chatId: scope.chatId,
      machineId: machine.sandboxId,
      template: config.template,
      workspaceId: scope.workspaceId,
    });
    if (!saved) {
      await machine.kill().catch(() => undefined);
      return { ok: false, failure: sandboxFailure('computer_unavailable') };
    }
    return { ok: true, machine };
  } catch (error) {
    return { ok: false, failure: classifySandboxFailure(error) };
  }
}
