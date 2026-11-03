import 'server-only';

import { Sandbox } from '@insforge/instabox-sdk';
import { readSandboxConfig } from './config';

/**
 * Thin wrapper over the sandbox provider, so nothing outside this file names
 * a vendor type. Every call passes its own credentials: the provider reads the
 * environment by default, and we would rather fail loudly than pick up a
 * different key than the one the config resolved.
 */
function requireApiKey(): string {
  const config = readSandboxConfig();
  if (!config.apiKey) {
    throw Object.assign(new Error('The agent computer is not configured.'), {
      code: 'missing_api_key',
    });
  }
  return config.apiKey;
}

export async function createMachine(options: {
  chatId: string;
  workspaceId: string;
}): Promise<Sandbox> {
  const config = readSandboxConfig();
  return Sandbox.create(config.template, {
    apiKey: requireApiKey(),
    metadata: { chat: options.chatId, service: 'paradox', workspace: options.workspaceId },
    vault: false,
  });
}

export async function connectMachine(machineId: string): Promise<Sandbox> {
  return Sandbox.connect(machineId, { apiKey: requireApiKey() });
}

export async function deleteMachine(machineId: string): Promise<void> {
  await Sandbox.kill(machineId, { apiKey: requireApiKey() });
}

export type MachineHandle = Sandbox;
