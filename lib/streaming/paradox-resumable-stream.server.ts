import { getRedisStreamClients } from './redis-stream-client.server.ts';
import { CHAT_STREAM_PROTOCOL, encodeChatStreamError } from './chat-stream-protocol.ts';

export const PARADOX_STREAM_TTL_SECONDS = process.env.PARADOX_STREAM_TTL_SECONDS
  ? parseInt(process.env.PARADOX_STREAM_TTL_SECONDS, 10)
  : 3600; // 1 hour (configurable via PARADOX_STREAM_TTL_SECONDS; accommodates connected apps and long MCP turns)

export const DONE_FRAME = 'event: done\ndata: {}\n\n';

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

import {
  cancelStreamAbandon,
  scheduleStreamAbandon,
} from './stream-abandon.ts';

export interface ActiveStreamMetadata {
  streamId: string;
  startedAt: number;
  modelId?: string;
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

export function getStreamPubSubKey(chatId: string, streamId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:stream:${streamId}:pubsub`;
}

export function getControlChannelKey(chatId: string): string {
  const prefix = getRedisKeyPrefix();
  return `{${prefix}:chat:${chatId}}:control`;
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
): Promise<() => Promise<void>> {
  const controllerKey = getLocalControllerKey(chatId, streamId);
  localAbortControllers.set(controllerKey, abortController);
  localAbortControllers.set(chatId, abortController);

  const clients = await getRedisStreamClients();
  if (!clients) {
    return async () => {
      cancelStreamAbandon(controllerKey);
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
  };

  try {
    await publisher.set(activeKey, JSON.stringify(metadata), {
      EX: PARADOX_STREAM_TTL_SECONDS,
    });
  } catch (err) {
    console.warn('[Paradox Stream] Failed to register active stream pointer:', err);
  }

  // Subscribe to control commands (e.g. Stop button)
  const controlListener = (message: string) => {
    try {
      const data = JSON.parse(message);
      const forThisStream = !data?.streamId || data.streamId === streamId;
      // A reader reattached, so the turn is no longer waiting for one.
      if (data?.action === 'attached' && forThisStream) {
        cancelStreamAbandon(controllerKey);
        return;
      }
      if (data?.action === 'abort' && forThisStream) {
        console.log(`[Paradox Stream] Received abort command for chat ${chatId} (stream ${streamId})`);
        cancelStreamAbandon(controllerKey);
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
    cancelStreamAbandon(controllerKey);
    localAbortControllers.delete(controllerKey);
    if (localAbortControllers.get(chatId) === abortController) {
      localAbortControllers.delete(chatId);
    }

    try {
      await subscriber.unsubscribe(controlChannel, controlListener);
    } catch {}

    // Atomic conditional expire: ONLY set 60s completion TTL if activeKey STILL points to this streamId
    await atomicConditionalExpire(publisher, activeKey, streamId, 60);
  };
}

/**
 * Arms the stop for a stream whose reader has gone away. The stop is a grace
 * period: a reader that reattaches inside it cancels this, so a reload keeps
 * its answer and a closed tab does not keep paying for one.
 */
export interface StreamAbandonArming {
  /** Empty for a temporary chat, which has no stream registry to consult. */
  chatId?: string | undefined;
  streamId: string;
  abortController: AbortController;
  graceMs?: number;
  /** Defaults to "the registered turn is still this controller". */
  isStillGenerating?: () => boolean;
}

export function armStreamAbandon({
  chatId,
  streamId,
  abortController,
  graceMs,
  isStillGenerating,
}: StreamAbandonArming): () => void {
  const key = getLocalControllerKey(chatId ?? streamId, streamId);
  scheduleStreamAbandon({
    key,
    ...(graceMs === undefined ? {} : { graceMs }),
    isStillGenerating:
      isStillGenerating ?? (() => localAbortControllers.get(key) === abortController),
    onAbandon: () => {
      console.log(
        `[Paradox Stream] Reader left ${chatId ? `chat ${chatId}` : 'a temporary chat'} (stream ${streamId}) and did not return; stopping the turn.`,
      );
      localAbortControllers.delete(key);
      abortController.abort();
    },
  });
  return () => cancelStreamAbandon(key);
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
): Promise<void> {
  const clients = await getRedisStreamClients();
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

  try {
    const multi = publisher.multi();
    multi.rPush(bufferKey, errorFrame);
    multi.publish(pubSubKey, errorFrame);
    multi.expire(bufferKey, 60);
    await multi.exec();

    await atomicConditionalDel(publisher, activeKey, streamId);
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
    if (!streamId) {
      await publisher.del(activeKey);
    } else {
      await atomicConditionalDel(publisher, activeKey, streamId);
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
): Promise<Response | null> {
  const clients = await getRedisStreamClients();
  if (!clients) return null;

  const metadata = await getActiveStreamMetadata(chatId);
  if (!metadata) return null;

  const resolvedTargetStreamId = typeof optionsOrStartIndex === 'object'
    ? optionsOrStartIndex.targetStreamId ?? targetStreamId
    : targetStreamId;

  if (resolvedTargetStreamId && metadata.streamId !== resolvedTargetStreamId) {
    return null;
  }

  const { streamId } = metadata;
  const { publisher, subscriber } = clients;

  // Someone is reading this turn again: the pending stop is off, and the
  // instance running the turn is told in case this reader landed elsewhere.
  cancelStreamAbandon(getLocalControllerKey(chatId, streamId));
  try {
    await publisher.publish(
      getControlChannelKey(chatId),
      JSON.stringify({ action: 'attached', streamId }),
    );
  } catch (err) {
    console.warn('[Paradox Stream] Failed to publish stream reattachment:', err);
  }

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

      // Keep connection alive while waiting for initial tokens, TTFT, or tool execution
      heartbeatInterval = setInterval(() => {
        if (isClosed) {
          clearInterval(heartbeatInterval);
          return;
        }
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          clearInterval(heartbeatInterval);
        }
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
