import { ChatStreamDecoder, type ChatStreamEvent } from './chat-stream-protocol.ts';
import {
  abortStreamPublishing,
  getActiveStreamIndexKey,
  getActiveStreamKey,
  isStreamAlive,
  listStaleActiveStreams,
  readStreamBuffer,
  removeFromActiveIndex,
  type ActiveStreamMetadata,
} from './paradox-resumable-stream.server.ts';
import type { RedisStreamClients } from './redis-stream-client.server.ts';

/**
 * A generation that dies — crashed isolate, deploy, provider hang that outlives
 * the platform's limit — leaves a pointer, a buffer of what it produced, and a
 * reader waiting. Nothing else in the system can tell that apart from a slow
 * model, so this sweep does: no liveness mark, no closing frame, and the turn's
 * work is written to the chat before the stream is closed for good.
 */

/** A stream with no liveness mark for this long is not coming back. */
export const REAP_STALE_AFTER_MS = 90_000;

/** Bounded per pass, so one sweep can never hold a worker for long. */
const REAP_BATCH_SIZE = 20;

export interface StreamReapSummary {
  reaped: number;
  skippedLive: number;
  dropped: number;
}

export interface StreamReapCandidate {
  chatId: string;
  content: string;
  modelId?: string;
  streamId: string;
  actorId?: string;
  workspaceId?: string;
}

export type StreamReapPersist = (candidate: StreamReapCandidate) => Promise<void>;

/** The answer a dead stream had produced, recovered from its own frames. */
export function contentFromFrames(frames: readonly string[]): string {
  if (frames.length === 0) return '';

  const decoder = new ChatStreamDecoder();
  let content = '';
  const apply = (event: ChatStreamEvent) => {
    if (event.type === 'content') content += event.content;
    else if (event.type === 'message') content = event.content;
  };

  for (const frame of frames) {
    for (const event of decoder.push(frame)) apply(event);
  }
  for (const event of decoder.finish()) apply(event);

  return content.trim();
}

async function readMetadata(
  chatId: string,
  clients: RedisStreamClients,
): Promise<ActiveStreamMetadata | null> {
  try {
    const raw = await clients.publisher.get(getActiveStreamKey(chatId));
    return raw ? (JSON.parse(raw) as ActiveStreamMetadata) : null;
  } catch {
    return null;
  }
}

/**
 * Closes every stream whose generator is gone: its work is persisted, its
 * readers get a terminal frame, and its keys are released.
 */
export async function reapStaleStreams(options: {
  clients: RedisStreamClients | null;
  persist: StreamReapPersist;
  now?: number;
  limit?: number;
}): Promise<StreamReapSummary> {
  const { clients: resolved, persist } = options;
  const summary: StreamReapSummary = { reaped: 0, skippedLive: 0, dropped: 0 };
  if (!resolved) return summary;

  const cutoff = (options.now ?? Date.now()) - REAP_STALE_AFTER_MS;
  const candidates = await listStaleActiveStreams(cutoff, options.limit ?? REAP_BATCH_SIZE, resolved);

  for (const chatId of candidates) {
    const metadata = await readMetadata(chatId, resolved);
    if (!metadata?.streamId) {
      await resolved.publisher.zRem(getActiveStreamIndexKey(), chatId).catch(() => undefined);
      summary.dropped += 1;
      continue;
    }

    if (await isStreamAlive(chatId, metadata.streamId, resolved)) {
      // Still generating: the index score is stale, the stream is not.
      await resolved.publisher.zAdd(getActiveStreamIndexKey(), {
        score: Date.now(),
        value: chatId,
      }).catch(() => undefined);
      summary.skippedLive += 1;
      continue;
    }

    const content = contentFromFrames(await readStreamBuffer(chatId, metadata.streamId, resolved));
    if (content.length > 0) {
      try {
        await persist({
          chatId,
          content,
          modelId: metadata.modelId,
          streamId: metadata.streamId,
          actorId: metadata.actorId,
          workspaceId: metadata.workspaceId,
        });
      } catch (error) {
        console.warn(`[Stream Reaper] Failed to persist recovered turn for chat ${chatId}:`, error);
      }
    }

    // Readers still attached get an ending; the buffer drains and then expires.
    await abortStreamPublishing(
      chatId,
      metadata.streamId,
      'The stream ended before the answer finished.',
      undefined,
      resolved,
    );
    await removeFromActiveIndex(chatId, metadata.streamId, resolved.publisher);
    summary.reaped += 1;
  }

  return summary;
}
