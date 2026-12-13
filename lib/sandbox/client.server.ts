import 'server-only';

import { Sandbox } from '@insforge/instabox-sdk';

/**
 * Thin wrapper over the sandbox provider, so nothing outside this file names a
 * vendor type. Every call takes the key it should use: the deployment's own key
 * for everyone the platform serves, or the workspace's key for a workspace that
 * brought one. Nothing here reads the environment on its own, so a call can
 * never quietly use a different account than the one it was given.
 */
export async function createMachine(options: {
  apiKey: string;
  chatId: string;
  template: string;
  workspaceId: string;
}): Promise<Sandbox> {
  return Sandbox.create(options.template, {
    apiKey: options.apiKey,
    metadata: { chat: options.chatId, service: 'paradox', workspace: options.workspaceId },
    vault: false,
  });
}

/** Every machine the key can see, which is exactly its own account's. */
export interface ListedMachine {
  id: string;
  metadata: Record<string, string>;
  state: string;
  templateId: string;
}

export async function listMachines(apiKey: string): Promise<ListedMachine[]> {
  const machines = await Sandbox.list({ apiKey });
  return machines.map((machine) => ({
    id: machine.sandboxId,
    metadata: machine.metadata ?? {},
    state: String(machine.state ?? ''),
    templateId: String(machine.templateId ?? ''),
  }));
}

export async function connectMachine(machineId: string, apiKey: string): Promise<Sandbox> {
  return Sandbox.connect(machineId, { apiKey });
}

export async function deleteMachine(machineId: string, apiKey: string): Promise<void> {
  await Sandbox.kill(machineId, { apiKey });
}

export type MachineHandle = Sandbox;
