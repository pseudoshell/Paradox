import 'server-only';

import type { MachineHandle } from './client.server';
import { connectMachine, createMachine, listMachines, type ListedMachine } from './client.server';
import { readSandboxConfig } from './config';
import { resolveWorkspaceComputerKey } from './credentials.server';
import { classifySandboxFailure, sandboxFailure, type SandboxFailure } from './errors';
import { decideProvision } from './provisioning';
import { chatSandboxRepository, type ChatSandboxRepository } from './repository.server';
import type { ChatSandboxRecord, ComputerScope } from './types';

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

/**
 * The key this call runs under: the workspace's own when it brought one, the
 * deployment's otherwise. A credential that will not decrypt fails the call
 * instead of falling back, because falling back would put a workspace's work
 * on the platform's machine.
 */
async function resolveKey(scope: ComputerScope): Promise<string | null> {
  if (scope.credentialId) {
    return resolveWorkspaceComputerKey(scope, scope.credentialId);
  }
  return readSandboxConfig().apiKey;
}

/** A machine the workspace already holds, or null once its row is retired. */
async function reuse(
  scope: ComputerScope,
  apiKey: string,
  record: ChatSandboxRecord,
  repository: ChatSandboxRepository,
  template: string,
): Promise<ComputerResult | null> {
  try {
    const machine = await connectMachine(record.machineId, apiKey);
    if (record.chatId === scope.chatId) {
      await repository.touch(scope.chatId);
    } else {
      // A workspace on one machine shares it: this chat keeps the same id, so
      // the next call finds it without repeating the search.
      await repository.save({
        actorId: scope.actorId,
        chatId: scope.chatId,
        machineId: record.machineId,
        template,
        workspaceId: scope.workspaceId,
      });
    }
    return { ok: true, machine };
  } catch (error) {
    if (!isMissingMachine(error)) {
      return { ok: false, failure: classifySandboxFailure(error) };
    }
    await repository.retire(record.chatId);
    return null;
  }
}

/**
 * A machine that already exists in the workspace's account: one this chat made
 * before its row was lost, one another chat made, or one its owner started by
 * hand. Adopting it is what a free Instabox plan needs, since a second create
 * is refused outright when the account already holds its one machine.
 */
async function adopt(
  scope: ComputerScope,
  apiKey: string,
  repository: ChatSandboxRepository,
): Promise<ComputerResult | null> {
  let machines: ListedMachine[];
  try {
    machines = await listMachines(apiKey);
  } catch {
    return null;
  }
  if (machines.length === 0) return null;
  // This chat's own machine first, then one already running, then anything
  // Paradox made here, then whatever the account has — including a machine its
  // owner started by hand in the dashboard.
  const preferred = machines.find((machine) => machine.metadata.chat === scope.chatId)
    ?? machines.find((machine) => machine.state === 'running')
    ?? machines.find((machine) => machine.metadata.service === 'paradox')
    ?? machines[0];
  try {
    const machine = await connectMachine(preferred.id, apiKey);
    await repository.save({
      actorId: scope.actorId,
      chatId: scope.chatId,
      machineId: preferred.id,
      template: preferred.templateId || scope.template,
      workspaceId: scope.workspaceId,
    });
    return { ok: true, machine };
  } catch (error) {
    // The account has a machine and it would not come up: say why, rather than
    // asking for another one the plan will refuse.
    return { ok: false, failure: classifySandboxFailure(error) };
  }
}

async function create(
  scope: ComputerScope,
  apiKey: string,
  repository: ChatSandboxRepository,
  template: string,
): Promise<ComputerResult> {
  try {
    const machine = await createMachine({
      apiKey,
      chatId: scope.chatId,
      template,
      workspaceId: scope.workspaceId,
    });
    const saved = await repository.save({
      actorId: scope.actorId,
      chatId: scope.chatId,
      machineId: machine.sandboxId,
      template,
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

async function provision(
  scope: ComputerScope,
  repository: ChatSandboxRepository,
): Promise<ComputerResult> {
  const config = readSandboxConfig();
  const apiKey = await resolveKey(scope);
  if (!apiKey) {
    return {
      ok: false,
      failure: sandboxFailure(scope.credentialId ? 'computer_key_invalid' : 'computer_key_missing'),
    };
  }

  const existing = await repository.find(scope.chatId);
  const workspaceMachine = scope.credentialId
    ? await repository.findForWorkspace(scope.workspaceId)
    : null;
  const decision = decideProvision({
    hasWorkspaceCredential: Boolean(scope.credentialId),
    platformMachineId: config.machineId,
    chatMachineId: existing?.machineId ?? null,
    workspaceMachineId: workspaceMachine?.machineId ?? null,
    activeMachineCount: existing ? 1 : await repository.countActive(scope.workspaceId),
    maxMachinesPerWorkspace: config.maxMachinesPerWorkspace,
  });

  if (decision === 'blocked') {
    return { ok: false, failure: sandboxFailure('computer_limit') };
  }

  // The deployment's own machine, shared by every chat that has no key of its
  // own. It is reached only through this branch, so a workspace with a key can
  // never land on it.
  if (decision === 'platform' && config.machineId) {
    try {
      return { ok: true, machine: await connectMachine(config.machineId, apiKey) };
    } catch (error) {
      return { ok: false, failure: classifySandboxFailure(error) };
    }
  }

  if (decision === 'workspace-reuse' && workspaceMachine) {
    const reused = await reuse(scope, apiKey, workspaceMachine, repository, scope.template);
    if (reused) return reused;
  }

  if (decision === 'reuse' && existing) {
    const reused = await reuse(scope, apiKey, existing, repository, scope.template);
    if (reused) return reused;
  }

  // Before asking for a new machine, take the one the account already has: an
  // account with a machine refuses to create another, and that refusal is what
  // reads to a person as "no free machine". This runs whenever a create is
  // about to happen, including right after a stale row was retired.
  const adopted = await adopt(scope, apiKey, repository);
  if (adopted) return adopted;

  return create(scope, apiKey, repository, scope.template);
}
