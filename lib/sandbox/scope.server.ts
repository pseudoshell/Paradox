import 'server-only';

import { requireServerActorContext } from '@/lib/auth/server';
import type { ProductId } from '@/lib/cloud/ids';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import { readSandboxConfig, isSandboxAvailable } from './config';
import type { ComputerScope } from './types';

/**
 * The computer is per chat and per workspace, so the scope only exists for a
 * persisted chat the signed-in actor can actually read. Temporary chats have no
 * chat row to hold a machine, and an anonymous request has no workspace.
 */
export async function resolveComputerScope(chatId: string | undefined): Promise<ComputerScope | null> {
  if (!chatId) return null;
  if (!isSandboxAvailable(readSandboxConfig())) return null;
  try {
    const context = await requireServerActorContext();
    await chatMessageRepository.readChat(context, chatId as ProductId);
    return {
      actorId: context.actorId,
      chatId,
      workspaceId: context.workspaceId,
    };
  } catch {
    return null;
  }
}
