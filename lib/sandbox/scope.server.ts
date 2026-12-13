import 'server-only';

import { requireServerActorContext } from '@/lib/auth/server';
import type { ProductId } from '@/lib/cloud/ids';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import { readSandboxConfig } from './config';
import { findWorkspaceComputerCredential, templateOfCredential } from './credentials.server';
import type { ComputerScope } from './types';

/**
 * A disabled computer used to be indistinguishable from one that failed to
 * resolve: both dropped the tools and left the model to say it had none. The
 * usual cause is a key that is configured while the flag is not, so that one
 * case says so once per process instead of failing in silence.
 */
let warnedDisabled = false;
let warnedResolution = false;

function reportDisabledComputer(hasApiKey: boolean): void {
  if (warnedDisabled || !hasApiKey) return;
  warnedDisabled = true;
  console.warn(
    '[COMPUTER] The agent computer is configured with an API key but AGENT_COMPUTER_ENABLED is off, '
    + 'so no computer tools are offered. An empty AGENT_COMPUTER_ENABLED in the environment shadows the '
    + 'value in .env.local.',
  );
}

/**
 * The computer is per chat and per workspace, so the scope only exists for a
 * persisted chat the signed-in actor can actually read. Temporary chats have no
 * chat row to hold a machine, and an anonymous request has no workspace.
 */
export async function resolveComputerScope(chatId: string | undefined): Promise<ComputerScope | null> {
  if (!chatId) return null;
  const config = readSandboxConfig();
  if (!config.enabled) {
    reportDisabledComputer(config.apiKey !== null);
    return null;
  }
  try {
    const context = await requireServerActorContext();
    await chatMessageRepository.readChat(context, chatId as ProductId);
    // A workspace that brought its own key gets a computer whether or not the
    // deployment has one of its own.
    const credential = await findWorkspaceComputerCredential(context);
    if (!config.apiKey && !credential) return null;
    return {
      actorId: context.actorId,
      chatId,
      workspaceId: context.workspaceId,
      credentialId: credential?.id ?? null,
      template: credential ? templateOfCredential(credential) : config.template,
    };
  } catch (error) {
    if (!warnedResolution) {
      warnedResolution = true;
      console.warn('[COMPUTER] No computer tools for this request:', error);
    }
    return null;
  }
}
