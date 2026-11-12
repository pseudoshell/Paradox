import { getRedisStreamClients } from './redis-stream-client.server.ts';
import type { RedisStreamClients } from './redis-stream-client.server.ts';
import {
  CHAT_STREAM_PROTOCOL,
  encodeChatStreamError,
  encodeChatStreamPing,
} from './chat-stream-protocol.ts';

export const PARADOX_STREAM_TTL_SECONDS = process.env.PARADOX_STREAM_TTL_SECONDS
  ? parseInt(process.env.PARADOX_STREAM_TTL_SECONDS, 10)
  : 3600; // 1 hour (configurable via PARADOX_STREAM_TTL_SECONDS; accommodates connected apps and long MCP turns)

export const DONE_FRAME = 'event: done\ndata: {}\n\n';

/**
 * How long a stopped turn stays reachable. A stop deletes nothing: the stream
 * still has to write its final frame and persist the partial answer, and a
 * reader who reconnects in that window should be able to drain the buffer
 * instead of landing on a 204. The pointer expires on its own after this.
 */
export const STREAM_STOP_GRACE_SECONDS = 60;

/**
 * How long a generation's liveness mark survives without being refreshed. The
 * generator touches it on every publish and every heartbeat, so a mark that has
 * expired means the process behind the stream is gone — the difference between
 * "the model is thinking" and "nobody is home", which the buffer alone cannot
 * tell you.
 */
export const STREAM_LIVENESS_TTL_SECONDS = 45;
const LIVENESS_TOUCH_INTERVAL_MS = 10_000;

const livenessTouchMap = new Map<string, number>();

export function encodeDoneFrame(
  metadata?: { messageId?: string; position?: number },
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: done\ndata: ${JSON.stringify(metadata || {})}\n\n`;
}

export function extractSequenceFromChunk(chunk: string): number | undefined {
  const match = chunk.match(/^id:\s*(\d+)/m);
  if (match && match[1]) {
    const num = parseInt(match[1], 10);
    return Number.isNaN(num) ? undefined : num;
  }
  return undefined;
}

export interface ActiveStreamMetadata {
  streamId: string;
  startedAt: number;
  modelId?: string;
  /** Who owns the turn, so a sweep can save its work without a request in hand. */
  actorId?: string;
  workspaceId?: string;
}

/** Every active stream in one place, scored by start time, for the sweeper. */
export function getActiveStreamIndexKey(): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:streams}:active`;
}

const localAbortControllers = new Map<string, AbortController>();

function getLocalControllerKey(chatId: string, streamId?: string): string {
  return streamId ? `${chatId}:${streamId}` : chatId;
}

export function getRedisKeyPrefix(): string {
  return process.env.REDIS_KEY_PREFIX?.trim() || 'paradox';
}

export function getActiveStreamKey(chatId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:active`;
}

export function getStreamBufferKey(chatId: string, streamId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:stream:${streamId}:chunks`;
}

export function getStreamLivenessKey(chatId: string, streamId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:stream:${streamId}:alive`;
}

export function getStreamPubSubKey(chatId: string, streamId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:stream:${streamId}:pubsub`;
}

export function getControlChannelKey(chatId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:control`;
}

/**
 * Marks the generation alive. Throttled: a token stream publishes many batches a
 * second and the mark only needs to beat its own TTL.
 */
export async function touchStreamLiveness(
  chatId: string,
  streamId: string,
  clients?: RedisStreamClients | null,
): Promise<void> {
  const key = getStreamLivenessKey(chatId, streamId);
  const now = Date.now();
  const last = livenessTouchMap.get(key) ?? 0;
  if (now - last < LIVENESS_TOUCH_INTERVAL_MS) return;
  livenessTouchMap.set(key, now);

  const resolved = clients ?? (await getRedisStreamClients());
  if (!resolved) return;
  try {
    await resolved.publisher.set(key, String(now), { EX: STREAM_LIVENESS_TTL_SECONDS });
  } catch (err) {
    console.warn('[Paradox Stream] Failed to touch stream liveness:', err);
  }
}

export async function isStreamAlive(
  chatId: string,
  streamId: string,
  clients?: RedisStreamClients | null,
): Promise<boolean> {
  const resolved = clients ?? (await getRedisStreamClients());
  if (!resolved) return false;
  try {
    const mark = await resolved.publisher.get(getStreamLivenessKey(chatId, streamId));
    return Boolean(mark);
  } catch {
    return false;
  }
}

export async function clearStreamLiveness(
  chatId: string,
  streamId: string,
  publisher: { del: (key: string) => Promise<unknown> },
): Promise<void> {
  livenessTouchMap.delete(getStreamLivenessKey(chatId, streamId));
  try {
    await publisher.del(getStreamLivenessKey(chatId, streamId));
  } catch {}
}

/**
 * Leaves the index only when the pointer still names this stream: an older
 * generation finishing must not remove its successor's entry.
 */
export async function removeFromActiveIndex(
  chatId: string,
  streamId: string,
  publisher: { get: (key: string) => Promise<string | null>; zRem: (key: string, member: string) => Promise<unknown> },
): Promise<void> {
  try {
    const raw = await publisher.get(getActiveStreamKey(chatId));
    if (raw) {
      const parsed = JSON.parse(raw) as ActiveStreamMetadata;
      if (parsed?.streamId && parsed.streamId !== streamId) return;
    }
    await publisher.zRem(getActiveStreamIndexKey(), chatId);
  } catch {}
}

/** Chats whose generation started before `cutoff`, oldest first. */
export async function listStaleActiveStreams(
  cutoff: number,
  limit: number,
  clients?: RedisStreamClients | null,
): Promise<string[]> {
  const resolved = clients ?? (await getRedisStreamClients());
  if (!resolved) return [];
  try {
    return await resolved.publisher.zRangeByScore(
      getActiveStreamIndexKey(),
      '-inf',
      String(cutoff),
      { LIMIT: { offset: 0, count: limit } },
    );
  } catch (err) {
    console.warn('[Paradox Stream] Failed to list stale streams:', err);
    return [];
  }
}

export async function readStreamBuffer(
  chatId: string,
  streamId: string,
  clients?: RedisStreamClients | null,
): Promise<string[]> {
  const resolved = clients ?? (await getRedisStreamClients());
  if (!resolved) return [];
  try {
    return await resolved.publisher.lRange(getStreamBufferKey(chatId, streamId), 0, -1);
  } catch {
    return [];
  }
}

const CONDITIONAL_EXPIRE_LUA = `
local cur = redis.call('get', KEYS[1])
if cur then
  local ok, data = pcall(cjson.decode, cur)
  if ok and data and data.streamId == ARGV[1] then
    return redis.call('expire', KEYS[1], tonumber(ARGV[2]))
  end
end
return 0
`;

const CONDITIONAL_DEL_LUA = `
local cur = redis.call('get', KEYS[1])
if cur then
  local ok, data = pcall(cjson.decode, cur)
  if ok and data and data.streamId == ARGV[1] then
    return redis.call('del', KEYS[1])
  end
end
return 0
`;

async function atomicConditionalExpire(
  publisher: any,
  key: string,
  streamId: string,
  ttlSeconds: number,
): Promise<void> {
  try {
    if (typeof publisher.eval === 'function') {
      await publisher.eval(CONDITIONAL_EXPIRE_LUA, {
        keys: [key],
        arguments: [streamId, String(ttlSeconds)],
      });
      return;
    }
    const current = await publisher.get(key);
    if (current) {
      const parsed = JSON.parse(current) as ActiveStreamMetadata;
      if (parsed.streamId === streamId) {
        await publisher.expire(key, ttlSeconds);
      }
    }
  } catch (err) {
    console.warn('[Paradox Stream] Failed atomic conditional expire:', err);
  }
}

async function atomicConditionalDel(
  publisher: any,
  key: string,
  streamId: string,
): Promise<void> {
  try {
    if (typeof publisher.eval === 'function') {
      await publisher.eval(CONDITIONAL_DEL_LUA, {
        keys: [key],
        arguments: [streamId],
      });
      return;
    }
    const current = await publisher.get(key);
    if (current) {
      const parsed = JSON.parse(current) as ActiveStreamMetadata;
      if (parsed.streamId === streamId) {
        await publisher.del(key);
      }
    }
  } catch (err) {
    console.warn('[Paradox Stream] Failed atomic conditional del:', err);
  }
}

/**
 * Registers an active generation turn in Cloud Redis and listens for cancellation signals.
 */
export async function registerActiveStream(
  chatId: string,
  streamId: string,
  abortController: AbortController,
  modelId?: string,
  owner?: { actorId?: string; workspaceId?: string },
): Promise<() => Promise<void>> {
  const controllerKey = getLocalControllerKey(chatId, streamId);
  localAbortControllers.set(controllerKey, abortController);
  localAbortControllers.set(chatId, abortController);

  const clients = await getRedisStreamClients();
  if (!clients) {
    return async () => {
      localAbortControllers.delete(controllerKey);
      if (localAbortControllers.get(chatId) === abortController) {
        localAbortControllers.delete(chatId);
      }
    };
  }

  const { publisher, subscriber } = clients;
  const activeKey = getActiveStreamKey(chatId);
  const controlChannel = getControlChannelKey(chatId);

  const metadata: ActiveStreamMetadata = {
    streamId,
    startedAt: Date.now(),
    ...(modelId ? { modelId } : {}),
    ...(owner?.actorId ? { actorId: owner.actorId } : {}),
    ...(owner?.workspaceId ? { workspaceId: owner.workspaceId } : {}),
  };

  try {
    // One generation per chat: a second one would race the first to append the
    // same turn, and would leave the first impossible to resume. Retire the
    // previous stream before claiming the pointer.
    const previous = await publisher.get(activeKey);
    if (previous) {
      const parsed = JSON.parse(previous) as ActiveStreamMetadata;
      if (parsed?.streamId && parsed.streamId !== streamId) {
        await publisher.publish(
          controlChannel,
          JSON.stringify({ action: 'abort', streamId: parsed.streamId }),
        );
        console.log(
          `[Paradox Stream] Superseded active stream ${parsed.streamId} for chat ${chatId}`,
        );
      }
    }
  } catch (err) {
    console.warn('[Paradox Stream] Failed to check the previous active stream:', err);
  }

  try {
    await publisher.set(activeKey, JSON.stringify(metadata), {
      EX: PARADOX_STREAM_TTL_SECONDS,
    });
    await publisher.zAdd(getActiveStreamIndexKey(), {
      score: metadata.startedAt,
      value: chatId,
    });
  } catch (err) {
    console.warn('[Paradox Stream] Failed to register active stream pointer:', err);
  }

  // Subscribe to control commands (e.g. Stop button)
  const controlListener = (message: string) => {
    try {
      const data = JSON.parse(message);
      if (data?.action === 'abort' && (!data?.streamId || data.streamId === streamId)) {
        console.log(`[Paradox Stream] Received abort command for chat ${chatId} (stream ${streamId})`);
        abortController.abort();
      }
    } catch (parseError) {
      console.warn('[Paradox Stream] Error parsing control message:', parseError);
    }
  };

  try {
    await subscriber.subscribe(controlChannel, controlListener);
  } catch (err) {
    console.warn('[Paradox Stream] Failed to subscribe to control channel:', err);
  }

  return async () => {
    localAbortControllers.delete(controllerKey);
    if (localAbortControllers.get(chatId) === abortController) {
      localAbortControllers.delete(chatId);
    }

    try {
      await subscriber.unsubscribe(controlChannel, controlListener);
    } catch {}

    // Atomic conditional expire: ONLY set 60s completion TTL if activeKey STILL points to this streamId
    await atomicConditionalExpire(publisher, activeKey, streamId, 60);
    await removeFromActiveIndex(chatId, streamId, publisher);
  };
}

const streamTtlRefreshMap = new Map<string, number>();

/**
 * Publishes a stream frame into Cloud Redis buffer and broadcasts to subscribers.
 * Uses Redis pipelining (multi) to send rPush and publish in a single round-trip.
 * Uses a sliding TTL refreshed periodically (every 45s of active streaming) so that
 * long-running streams (like Deep Research) never expire mid-stream, while avoiding
 * excessive per-token EXPIRE overhead on Upstash.
 */
export interface StreamChunkPayload {
  chunk: string;
  sequenceNumber?: number;
}

/**
 * Publishes a batch of stream frames into Cloud Redis buffer and broadcasts to subscribers.
 * Uses Redis pipelining (multi) to send rPush and publish for the entire batch in a single round-trip,
 * eliminating the 20-30 tokens/second sequential network RTT bottleneck on Upstash.
 */
export async function publishStreamChunks(
  chatId: string,
  streamId: string,
  items: StreamChunkPayload[],
): Promise<void> {
  if (items.length === 0) return;
  const clients = await getRedisStreamClients();
  if (!clients) return;

  await touchStreamLiveness(chatId, streamId, clients);

  const { publisher } = clients;
  const bufferKey = getStreamBufferKey(chatId, streamId);
  const pubSubKey = getStreamPubSubKey(chatId, streamId);
  const activeKey = getActiveStreamKey(chatId);

  const framedChunks = items.map(({ chunk, sequenceNumber }) =>
    sequenceNumber !== undefined && !chunk.startsWith('id:')
      ? `id: ${sequenceNumber}\n${chunk}`
      : chunk,
  );

  const now = Date.now();
  const lastRefresh = streamTtlRefreshMap.get(bufferKey) ?? 0;
  const shouldRefreshTtl = (now - lastRefresh) > 45_000;

  try {
    const multi = publisher.multi();
    multi.rPush(bufferKey, framedChunks);
    for (const framedChunk of framedChunks) {
      multi.publish(pubSubKey, framedChunk);
    }
    if (shouldRefreshTtl) {
      streamTtlRefreshMap.set(bufferKey, now);
      multi.expire(bufferKey, PARADOX_STREAM_TTL_SECONDS);
      multi.expire(activeKey, PARADOX_STREAM_TTL_SECONDS);
    }
    await multi.exec();
  } catch (err) {
    console.warn('[Paradox Stream] Failed to publish stream chunks:', err);
  }
}

/**
 * Publishes a single stream frame into Cloud Redis buffer and broadcasts to subscribers.
 * Delegates to publishStreamChunks for consistent, pipelined handling.
 */
export async function publishStreamChunk(
  chatId: string,
  streamId: string,
  chunk: string,
  sequenceNumber?: number,
): Promise<void> {
  return publishStreamChunks(chatId, streamId, [{ chunk, sequenceNumber }]);
}

/**
 * Signals completion of the stream to all reconnecting subscribers.
 * Sets a tight 60s TTL on the buffer key to immediately reclaim Upstash RAM storage.
 */
export async function finishStreamPublishing(
  chatId: string,
  streamId: string,
  metadata?: { messageId?: string; position?: number },
  sequenceNumber?: number,
): Promise<void> {
  const clients = await getRedisStreamClients();
  if (!clients) return;

  const { publisher } = clients;
  const bufferKey = getStreamBufferKey(chatId, streamId);
  const pubSubKey = getStreamPubSubKey(chatId, streamId);
  const doneFrame = encodeDoneFrame(
    metadata,
    sequenceNumber !== undefined ? { id: sequenceNumber } : undefined,
  );
  streamTtlRefreshMap.delete(bufferKey);
  await clearStreamLiveness(chatId, streamId, publisher);

  try {
    const multi = publisher.multi();
    multi.rPush(bufferKey, doneFrame);
    multi.publish(pubSubKey, doneFrame);
    multi.expire(bufferKey, 60);
    await multi.exec();
  } catch (err) {
    console.warn('[Paradox Stream] Failed to finish stream publishing:', err);
  }
}

/**
 * Signals an error or interruption of the stream to all reconnecting subscribers.
 * Publishes an error frame, sets a short 60s TTL on the buffer key, and clears the activeKey.
 */
export async function abortStreamPublishing(
  chatId: string,
  streamId: string,
  errorReason = 'The stream was interrupted.',
  sequenceNumber?: number,
  injectedClients?: RedisStreamClients | null,
): Promise<void> {
  const clients = injectedClients ?? (await getRedisStreamClients());
  if (!clients) return;

  const { publisher } = clients;
  const bufferKey = getStreamBufferKey(chatId, streamId);
  const pubSubKey = getStreamPubSubKey(chatId, streamId);
  const activeKey = getActiveStreamKey(chatId);
  const errorFrame = encodeChatStreamError(
    errorReason,
    sequenceNumber !== undefined ? { id: sequenceNumber } : undefined,
  );
  streamTtlRefreshMap.delete(bufferKey);
  await clearStreamLiveness(chatId, streamId, publisher);

  try {
    const multi = publisher.multi();
    multi.rPush(bufferKey, errorFrame);
    multi.publish(pubSubKey, errorFrame);
    multi.expire(bufferKey, 60);
    await multi.exec();

    await atomicConditionalDel(publisher, activeKey, streamId);
    await publisher.zRem(getActiveStreamIndexKey(), chatId);
  } catch (err) {
    console.warn('[Paradox Stream] Failed to abort stream publishing:', err);
  }
}

/**
 * Explicitly halts an in-flight server generation for a chat.
 */
export async function stopActiveStream(chatId: string, streamId?: string): Promise<boolean> {
  let locallyAborted = false;
  if (streamId) {
    const key = getLocalControllerKey(chatId, streamId);
    const controller = localAbortControllers.get(key);
    if (controller) {
      controller.abort();
      localAbortControllers.delete(key);
      locallyAborted = true;
    }
  } else {
    const prefix = `${chatId}:`;
    localAbortControllers.forEach((controller, key) => {
      if (key === chatId || key.startsWith(prefix)) {
        controller.abort();
        localAbortControllers.delete(key);
        locallyAborted = true;
      }
    });
  }

  const clients = await getRedisStreamClients();
  if (!clients) {
    return locallyAborted;
  }

  const { publisher } = clients;
  try {
    await publisher.publish(
      getControlChannelKey(chatId),
      JSON.stringify({ action: 'abort', ...(streamId ? { streamId } : {}) }),
    );
    const activeKey = getActiveStreamKey(chatId);
    if (streamId) {
      await atomicConditionalExpire(publisher, activeKey, streamId, STREAM_STOP_GRACE_SECONDS);
    } else {
      // The caller did not name a stream, so the pointer is expired as it stands
      // rather than deleted: whatever the buffer holds stays resumable briefly.
      await publisher.expire(activeKey, STREAM_STOP_GRACE_SECONDS);
    }
    return true;
  } catch (err) {
    console.warn('[Paradox Stream] Error sending stop signal:', err);
    return locallyAborted;
  }
}

/**
 * Retrieves the active stream ID for a chat if generation is currently in flight.
 */
export async function getActiveStreamMetadata(
  chatId: string,
): Promise<ActiveStreamMetadata | null> {
  const clients = await getRedisStreamClients();
  if (!clients) return null;
  return readActiveStreamMetadata(chatId, clients);
}

async function readActiveStreamMetadata(
  chatId: string,
  clients: RedisStreamClients,
): Promise<ActiveStreamMetadata | null> {
  try {
    const raw = await clients.publisher.get(getActiveStreamKey(chatId));
    if (!raw) return null;
    return JSON.parse(raw) as ActiveStreamMetadata;
  } catch (err) {
    console.warn('[Paradox Stream] Error reading active stream metadata:', err);
    return null;
  }
}

export interface ResumedStreamOptions {
  afterSequence?: number;
  startIndex?: number;
  targetStreamId?: string;
}

/**
 * Resumes an in-flight stream from Cloud Redis using a subscribe-first, gapless replay strategy.
 * Subscribes to live incoming chunks first to eliminate race windows, then replays past
 * buffered chunks from afterSequence, and drains staged chunks with deduplication.
 */
export async function createResumedStreamResponse(
  chatId: string,
  optionsOrStartIndex: ResumedStreamOptions | number = -1,
  targetStreamId?: string,
  injectedClients?: RedisStreamClients | null,
): Promise<Response | null> {
  const clients = injectedClients ?? (await getRedisStreamClients());
  if (!clients) return null;

  const metadata = injectedClients
    ? await readActiveStreamMetadata(chatId, clients)
    : await getActiveStreamMetadata(chatId);
  if (!metadata) return null;

  const resolvedTargetStreamId = typeof optionsOrStartIndex === 'object'
    ? optionsOrStartIndex.targetStreamId ?? targetStreamId
    : targetStreamId;

  if (resolvedTargetStreamId && metadata.streamId !== resolvedTargetStreamId) {
    return null;
  }

  const { streamId } = metadata;
  const { publisher, subscriber } = clients;
  const bufferKey = getStreamBufferKey(chatId, streamId);
  const pubSubKey = getStreamPubSubKey(chatId, streamId);

  let initialStartIndex = 0;
  let targetAfterSeq = -1;

  if (typeof optionsOrStartIndex === 'number') {
    if (optionsOrStartIndex > 0) {
      initialStartIndex = optionsOrStartIndex;
      targetAfterSeq = optionsOrStartIndex - 1;
    } else if (optionsOrStartIndex === 0) {
      initialStartIndex = 0;
      targetAfterSeq = -1;
    } else {
      initialStartIndex = 0;
      targetAfterSeq = -1;
    }
  } else if (typeof optionsOrStartIndex === 'object') {
    if (optionsOrStartIndex.afterSequence !== undefined) {
      targetAfterSeq = optionsOrStartIndex.afterSequence;
      initialStartIndex = Math.max(0, targetAfterSeq + 1);
    } else if (optionsOrStartIndex.startIndex !== undefined) {
      initialStartIndex = Math.max(0, optionsOrStartIndex.startIndex);
      targetAfterSeq = initialStartIndex - 1;
    }
  }

  // A cursor past the end of the buffer would replay nothing and then wait
  // forever on a stream the reader has already seen all of.
  try {
    const bufferedLength = await publisher.lLen(bufferKey);
    if (bufferedLength >= 0) {
      initialStartIndex = Math.min(initialStartIndex, bufferedLength);
    }
  } catch {}

  // Whether the process behind this stream is still alive decides how the
  // reader is treated below: followed, or told the turn is over.
  const aliveAtConnect = await isStreamAlive(chatId, streamId, clients);

  const encoder = new TextEncoder();
  let isClosed = false;
  let heartbeatInterval: any;

  const stagedLiveMessages: string[] = [];
  let isReplayPhase = true;
  let liveListener: ((message: string) => void) | undefined;

  const readableStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // Force immediate header flush to prevent proxy/middleware buffering on pre-token resumption
      try {
        controller.enqueue(encoder.encode(': padding' + ' '.repeat(4096) + '\n\n'));
      } catch {}

      // Keep the connection alive while waiting for tokens, TTFT, or a long tool
      // call — and stop pretending once the generation behind it is gone.
      heartbeatInterval = setInterval(() => {
        if (isClosed) {
          clearInterval(heartbeatInterval);
          return;
        }
        void (async () => {
          const alive = await isStreamAlive(chatId, streamId, clients);
          if (isClosed) return;
          if (!alive) {
            // Nobody is generating: say so and close, instead of heart-beating a
            // dead turn until the reader gives up.
            isClosed = true;
            clearInterval(heartbeatInterval);
            try {
              controller.enqueue(
                encoder.encode(encodeChatStreamError('The stream ended before the answer finished.')),
              );
            } catch {}
            try { controller.close(); } catch {}
            return;
          }
          try {
            controller.enqueue(encoder.encode(encodeChatStreamPing()));
          } catch {
            clearInterval(heartbeatInterval);
          }
        })();
      }, 15000);

      let highestReplayedSeq = targetAfterSeq;

      // STEP 1: Subscribe to live channel FIRST so no chunk published during lRange is lost
      liveListener = (message: string) => {
        if (isClosed) return;
        if (isReplayPhase) {
          stagedLiveMessages.push(message);
        } else {
          const liveSeq = extractSequenceFromChunk(message);
          if (liveSeq !== undefined && liveSeq <= highestReplayedSeq) {
            return;
          }
          if (liveSeq !== undefined && liveSeq > highestReplayedSeq) {
            highestReplayedSeq = liveSeq;
          }
          try {
            controller.enqueue(encoder.encode(message));
          } catch {}
          if (message.includes('event: done') || message.includes('event: error')) {
            isClosed = true;
            clearInterval(heartbeatInterval);
            if (liveListener) {
              subscriber.unsubscribe(pubSubKey, liveListener).catch(() => {});
            }
            try { controller.close(); } catch {}
          }
        }
      };

      try {
        await subscriber.subscribe(pubSubKey, liveListener);
      } catch (subError) {
        console.warn('[Paradox Stream] Subscriber error on resume:', subError);
        clearInterval(heartbeatInterval);
        controller.close();
        return;
      }

      // STEP 2: Fetch history from Redis buffer starting from initialStartIndex
      let bufferedChunks: string[] = [];
      try {
        bufferedChunks = await publisher.lRange(bufferKey, initialStartIndex, -1);
      } catch (err) {
        console.warn('[Paradox Stream] Failed to read stream buffer:', err);
      }

      // STEP 3: Replay buffered chunks to client
      let alreadyFinished = false;

      for (let i = 0; i < bufferedChunks.length; i++) {
        const chunk = bufferedChunks[i];
        const seq = extractSequenceFromChunk(chunk) ?? (initialStartIndex + i);
        if (seq > highestReplayedSeq) {
          highestReplayedSeq = seq;
        }
        controller.enqueue(encoder.encode(chunk));
        if (chunk.includes('event: done') || chunk.includes('event: error')) {
          alreadyFinished = true;
          break;
        }
      }

      if (alreadyFinished) {
        isClosed = true;
        clearInterval(heartbeatInterval);
        try { await subscriber.unsubscribe(pubSubKey, liveListener); } catch {}
        try { controller.close(); } catch {}
        return;
      }

      if (!aliveAtConnect) {
        // The buffer held no closing frame and no process is alive to send one:
        // the turn died mid-flight. Report it instead of waiting on pub/sub.
        isClosed = true;
        clearInterval(heartbeatInterval);
        try {
          controller.enqueue(
            encoder.encode(encodeChatStreamError('The stream ended before the answer finished.')),
          );
        } catch {}
        try { await subscriber.unsubscribe(pubSubKey, liveListener); } catch {}
        try { controller.close(); } catch {}
        await atomicConditionalDel(publisher, getActiveStreamKey(chatId), streamId);
        return;
      }

      // STEP 4: Drain staged messages with sequence deduplication while still staging
      while (stagedLiveMessages.length > 0) {
        if (isClosed) break;
        const stagedMessage = stagedLiveMessages.shift()!;
        const stagedSeq = extractSequenceFromChunk(stagedMessage);
        if (stagedSeq !== undefined && stagedSeq <= highestReplayedSeq) {
          continue; // Already sent via bufferedChunks
        }
        if (stagedSeq !== undefined && stagedSeq > highestReplayedSeq) {
          highestReplayedSeq = stagedSeq;
        }
        try {
          controller.enqueue(encoder.encode(stagedMessage));
        } catch {}
        if (stagedMessage.includes('event: done') || stagedMessage.includes('event: error')) {
          isClosed = true;
          clearInterval(heartbeatInterval);
          if (liveListener) {
            try { await subscriber.unsubscribe(pubSubKey, liveListener); } catch {}
          }
          try { controller.close(); } catch {}
          return;
        }
      }

      // STEP 5: Switch to live mode ONLY after staged queue is completely drained
      isReplayPhase = false;
    },
    async cancel() {
      isClosed = true;
      clearInterval(heartbeatInterval);
      if (liveListener) {
        try {
          await subscriber.unsubscribe(pubSubKey, liveListener);
        } catch {}
      }
    },
  });

  return new Response(readableStream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Transfer-Encoding': 'chunked',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Content-Encoding': 'none',
      'X-Paradox-Stream-Protocol': CHAT_STREAM_PROTOCOL,
      'X-Paradox-Resumed': 'true',
      'X-Paradox-Stream-Id': streamId,
      ...(metadata.modelId ? { 'X-Paradox-Stream-Model': metadata.modelId } : {}),
    },
  });
}
