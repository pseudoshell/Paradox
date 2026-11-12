import 'server-only';

import { REAP_STALE_AFTER_MS, reapStaleStreams, type StreamReapCandidate } from './stream-reaper.ts';
import { getRedisStreamClients } from './redis-stream-client.server.ts';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { parseAppendMessageCommand } from '@/lib/chats/validation';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import type { ActorContext } from '@/lib/auth/context';

export { contentFromFrames, REAP_STALE_AFTER_MS } from './stream-reaper.ts';
export type { StreamReapCandidate, StreamReapSummary } from './stream-reaper.ts';

/** How often any single process bothers to look. */
const OPPORTUNISTIC_INTERVAL_MS = 5 * 60_000;

let lastOpportunisticSweep = 0;

/**
 * Writes the recovered answer through the ordinary message repository. The
 * repository's own duplicate check is not used here because it is service-level;
 * the sweep checks the tail itself, so a stream that saved just before it died
 * is not saved twice.
 */
async function persistRecoveredTurn(candidate: StreamReapCandidate): Promise<void> {
  const { actorId, workspaceId } = candidate;
  if (!actorId || !workspaceId) {
    console.warn(`[Stream Reaper] No owner recorded for chat ${candidate.chatId}; keeping the buffer only.`);
    return;
  }

  const context = {
    actorId: actorId as ProductId,
    workspaceId: workspaceId as ProductId,
    membershipRole: 'member',
    assuranceLevel: 'aal1',
    authUserId: actorId,
    sessionId: 'stream-reaper',
  } as ActorContext;

  const chatId = candidate.chatId as ProductId;
  const recent = await chatMessageRepository.listMessages(context, {
    chatId,
    direction: 'backward',
    beforePosition: null,
    limit: 1,
  });
  const tail = recent.items[0];
  if (tail?.role === 'assistant' && tail.content.trim() === candidate.content) {
    return;
  }

  const command = parseAppendMessageCommand(
    {
      chatId,
      role: 'assistant',
      content: candidate.content,
      modelId: candidate.modelId ?? undefined,
    },
    createProductId(),
  );

  const saved = await chatMessageRepository.appendMessage(context, command);
  console.log(
    `[Stream Reaper] Recovered ${candidate.content.length} chars from stream ${candidate.streamId} into message ${saved.id} (chat ${candidate.chatId})`,
  );
}

/** Runs one sweep with the real Redis clients and the real writer. */
export async function reapWithDefaults(): Promise<{ reaped: number; skippedLive: number; dropped: number }> {
  const clients = await getRedisStreamClients();
  return reapStaleStreams({ clients, persist: persistRecoveredTurn });
}

/**
 * Cheap enough to run on ordinary chat traffic: at most one sweep every five
 * minutes per process, never awaited by the request that triggered it.
 */
export function maybeReapStaleStreamsInBackground(): void {
  const now = Date.now();
  if (now - lastOpportunisticSweep < OPPORTUNISTIC_INTERVAL_MS) return;
  lastOpportunisticSweep = now;
  void reapWithDefaults().catch((error) => {
    console.warn('[Stream Reaper] Opportunistic sweep failed:', error);
  });
}
