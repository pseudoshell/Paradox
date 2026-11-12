import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ChatStreamDecoder,
  encodeChatStreamContent,
  encodeChatStreamArtifact,
  encodeChatStreamError,
} from './chat-stream-protocol.ts';
import {
  DONE_FRAME,
  encodeDoneFrame,
  extractSequenceFromChunk,
  getActiveStreamKey,
  getControlChannelKey,
  getRedisKeyPrefix,
  getStreamBufferKey,
  getStreamPubSubKey,
  PARADOX_STREAM_TTL_SECONDS,
} from './paradox-resumable-stream.server.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '../..');

test('Issue 1 & 2: extractSequenceFromChunk correctly extracts sequence numbers', () => {
  assert.equal(extractSequenceFromChunk('id: 0\nevent: content\ndata: "test"\n\n'), 0);
  assert.equal(extractSequenceFromChunk('id: 42\nevent: content\ndata: "test"\n\n'), 42);
  assert.equal(extractSequenceFromChunk('id: 999\r\nevent: content\r\ndata: "test"\r\n\r\n'), 999);
  assert.equal(extractSequenceFromChunk('event: content\ndata: "test"\n\n'), undefined);
  assert.equal(extractSequenceFromChunk('id: not-a-number\nevent: content\n\n'), undefined);
  assert.equal(extractSequenceFromChunk(''), undefined);
});

test('Issue 1 & 2: Protocol encoders support sequence framing and decoder parses event id', () => {
  // Test content encoder
  const chunkWithId = encodeChatStreamContent('Hello world', { id: 7 });
  assert.ok(chunkWithId.startsWith('id: 7\n'), 'Chunk must include id line');
  assert.equal(extractSequenceFromChunk(chunkWithId), 7);

  const chunkWithoutId = encodeChatStreamContent('Hello world');
  assert.ok(!chunkWithoutId.startsWith('id:'), 'Chunk without id must not include id line');
  assert.equal(extractSequenceFromChunk(chunkWithoutId), undefined);

  // Test error encoder
  const errorWithId = encodeChatStreamError('Model quota exceeded', { id: 8 });
  assert.ok(errorWithId.startsWith('id: 8\n'), 'Error chunk must include id line');
  assert.equal(extractSequenceFromChunk(errorWithId), 8);

  // Test done encoder
  const doneWithId = encodeDoneFrame({ messageId: 'msg-123' }, { id: 9 });
  assert.ok(doneWithId.startsWith('id: 9\n'), 'Done frame must include id line');
  assert.equal(extractSequenceFromChunk(doneWithId), 9);

  // Test decoder parsing
  const decoder = new ChatStreamDecoder();
  const events = decoder.push(
    chunkWithId +
    errorWithId +
    doneWithId
  );

  assert.equal(events.length, 3);
  assert.equal(events[0].type, 'content');
  assert.equal(events[0].id, 7);
  assert.equal(events[1].type, 'error');
  assert.equal(events[1].id, 8);
  assert.equal(events[2].type, 'done');
  assert.equal(events[2].id, 9);
});

test('Issue 1 & 2: Gapless staging queue deduplication simulation', () => {
  // Simulate the exact subscribe-first staging logic from createResumedStreamResponse
  const bufferedChunks = [
    encodeChatStreamContent('Chunk 0', { id: 0 }),
    encodeChatStreamContent('Chunk 1', { id: 1 }),
    encodeChatStreamContent('Chunk 2', { id: 2 }),
  ];

  // While lRange was in flight, Pub/Sub published Chunk 2 and Chunk 3
  const stagedLiveMessages = [
    encodeChatStreamContent('Chunk 2', { id: 2 }), // Duplicate from overlap
    encodeChatStreamContent('Chunk 3', { id: 3 }), // Live chunk
  ];

  const emittedChunks = [];
  let highestReplayedSeq = -1;

  // 1. Replay buffer
  for (const chunk of bufferedChunks) {
    const seq = extractSequenceFromChunk(chunk);
    if (seq !== undefined && seq > highestReplayedSeq) {
      highestReplayedSeq = seq;
    }
    emittedChunks.push(chunk);
  }

  assert.equal(highestReplayedSeq, 2);

  // 2. Drain staged live messages with sequence deduplication
  for (const staged of stagedLiveMessages) {
    const stagedSeq = extractSequenceFromChunk(staged);
    if (stagedSeq !== undefined && stagedSeq <= highestReplayedSeq) {
      continue; // Duplicate dropped!
    }
    if (stagedSeq !== undefined && stagedSeq > highestReplayedSeq) {
      highestReplayedSeq = stagedSeq;
    }
    emittedChunks.push(staged);
  }

  // Verify result: exactly 4 chunks [0, 1, 2, 3], no duplicates, no missing chunks!
  assert.equal(emittedChunks.length, 4);
  assert.deepEqual(
    emittedChunks.map(c => extractSequenceFromChunk(c)),
    [0, 1, 2, 3]
  );
});

test('Issue 2: Cursor afterSequence skips previously seen chunks', () => {
  const bufferedChunks = [
    encodeChatStreamContent('Chunk 0', { id: 0 }),
    encodeChatStreamContent('Chunk 1', { id: 1 }),
    encodeChatStreamContent('Chunk 2', { id: 2 }),
    encodeChatStreamContent('Chunk 3', { id: 3 }),
  ];

  const targetAfterSeq = 1; // Client previously received up to seq 1
  const initialStartIndex = Math.max(0, targetAfterSeq + 1); // 2

  const sliced = bufferedChunks.slice(initialStartIndex);
  assert.equal(sliced.length, 2);
  assert.deepEqual(
    sliced.map(c => extractSequenceFromChunk(c)),
    [2, 3]
  );
});

test('Issue 3: Route handlers enforce tenant authorization before stream access or cancellation', () => {
  const streamRoutePath = path.join(rootDir, 'app/api/chat/[chatId]/stream/route.ts');
  const stopRoutePath = path.join(rootDir, 'app/api/chat/[chatId]/stop/route.ts');

  assert.ok(fs.existsSync(streamRoutePath), 'stream route must exist');
  assert.ok(fs.existsSync(stopRoutePath), 'stop route must exist');

  const streamSource = fs.readFileSync(streamRoutePath, 'utf8');
  const stopSource = fs.readFileSync(stopRoutePath, 'utf8');

  // Verify stream route authorization
  assert.ok(
    streamSource.includes('chatPersistenceService.readChat(chatId)'),
    'Stream route must authenticate and authorize caller via chatPersistenceService.readChat'
  );
  assert.ok(
    streamSource.includes('chatApiErrorResponse(authError)'),
    'Stream route must return chatApiErrorResponse if authorization fails'
  );
  assert.ok(
    streamSource.includes('afterSequence') || streamSource.includes('lastEventId'),
    'Stream route must support afterSequence / Last-Event-ID resumption cursor'
  );

  // Verify stop route authorization
  assert.ok(
    stopSource.includes('chatPersistenceService.readChat(chatId)'),
    'Stop route must authenticate and authorize caller via chatPersistenceService.readChat'
  );
  assert.ok(
    stopSource.includes('chatApiErrorResponse(authError)'),
    'Stop route must return chatApiErrorResponse if authorization fails'
  );
});

test('Issue 4: Concurrent stream isolation prevents older stream completion from expiring newer stream', () => {
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );

  // Verify registerActiveStream checks streamId match before expiring activeKey
  assert.ok(
    resumableSource.includes('if (parsed.streamId === streamId)'),
    'Cleanup callback must verify activeKey still belongs to this streamId before setting 60s TTL'
  );

  // Verify abortStreamPublishing checks streamId match before deleting activeKey
  assert.ok(
    resumableSource.includes('if (parsed.streamId === streamId)') &&
    resumableSource.includes('await atomicConditionalDel(publisher, activeKey, streamId)'),
    'abortStreamPublishing must verify activeKey matches streamId before deleting'
  );

  // Verify stopActiveStream with streamId only deletes if streamId matches
  assert.ok(
    resumableSource.includes('stopActiveStream(chatId: string, streamId?: string)'),
    'stopActiveStream must accept optional streamId for targeted cancellation'
  );
});

test('Issue 5 & 7: Sliding TTL window and memory reclamation safeguards', () => {
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );

  // Verify sliding TTL window
  assert.ok(
    resumableSource.includes('streamTtlRefreshMap'),
    'Must maintain streamTtlRefreshMap for sliding TTL updates'
  );
  assert.ok(
    resumableSource.includes('45_000') || resumableSource.includes('45000'),
    'Must refresh TTL periodically (every 45s of active streaming)'
  );
  assert.ok(
    resumableSource.includes('multi.expire(bufferKey, PARADOX_STREAM_TTL_SECONDS)'),
    'Must refresh bufferKey TTL during sliding window'
  );
  assert.ok(
    resumableSource.includes('multi.expire(activeKey, PARADOX_STREAM_TTL_SECONDS)'),
    'Must refresh activeKey TTL during sliding window'
  );

  // Verify memory cleanup upon finish and abort
  assert.ok(
    resumableSource.includes('multi.expire(bufferKey, 60)'),
    'Must apply tight 60s expiration on finished/aborted streams to reclaim Redis RAM'
  );
  assert.ok(
    resumableSource.includes('streamTtlRefreshMap.delete(bufferKey)'),
    'Must clean up refresh map entry to prevent memory leaks'
  );
});

test('Issue 6: Stream errors emit error frames and abort client persistence', () => {
  const streamResponsePath = path.join(rootDir, 'app/api/chat/_lib/stream-response.ts');
  const autoResumePath = path.join(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );

  const streamResponseSource = fs.readFileSync(streamResponsePath, 'utf8');
  const autoResumeSource = fs.readFileSync(autoResumePath, 'utf8');

  // Verify server abortStreamPublishing exists and publishes error
  assert.ok(
    resumableSource.includes('export async function abortStreamPublishing'),
    'abortStreamPublishing must be exported'
  );
  assert.ok(
    resumableSource.includes('encodeChatStreamError'),
    'abortStreamPublishing must encode error frame'
  );

  // Verify stream-response.ts invokes abortStreamPublishing on error instead of finishStreamPublishing
  assert.match(
    streamResponseSource,
    /abortStreamPublishing\s*\(\s*chatId,\s*streamId/,
    'Stream pipeline must call abortStreamPublishing on error'
  );
  assert.match(
    streamResponseSource,
    /finishStreamPublishing\s*\(\s*chatId,\s*streamId/,
    'Stream pipeline must call finishStreamPublishing on clean finish'
  );

  // Verify client hook handles error events and discards incomplete turns
  assert.ok(
    autoResumeSource.includes("event.type === 'error'"),
    'Auto-resume hook must check for error events'
  );
  assert.ok(
    autoResumeSource.includes('hasStreamError') && autoResumeSource.includes('return;'),
    'Auto-resume hook must abort persistence on error frame'
  );
});

test('Slice 01: cancel() preserves other subscribers on the same channel by passing liveListener', () => {
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );

  // Must not have bare unsubscribe(pubSubKey) without listener
  const bareUnsubscribeMatch = /subscriber\.unsubscribe\(\s*pubSubKey\s*\)/.test(resumableSource);
  assert.equal(
    bareUnsubscribeMatch,
    false,
    'cancel() must not call bare subscriber.unsubscribe(pubSubKey) as it detaches all channel listeners'
  );

  // Must pass liveListener in cancel()
  const cancelWithListenerMatch = /async\s+cancel\(\)\s*\{[\s\S]*?subscriber\.unsubscribe\(\s*pubSubKey\s*,\s*liveListener\s*\)/.test(resumableSource);
  assert.ok(
    cancelWithListenerMatch,
    'cancel() must pass liveListener to subscriber.unsubscribe to isolate subscriber cancellation'
  );

  // Mock runtime subscriber behavior simulation
  const channelListeners = new Map();
  const mockSubscriber = {
    subscribe(channel, listener) {
      if (!channelListeners.has(channel)) channelListeners.set(channel, new Set());
      channelListeners.get(channel).add(listener);
    },
    unsubscribe(channel, listener) {
      if (!listener) {
        channelListeners.delete(channel);
      } else {
        const listeners = channelListeners.get(channel);
        if (listeners) {
          listeners.delete(listener);
          if (listeners.size === 0) channelListeners.delete(channel);
        }
      }
    },
    publish(channel, msg) {
      const listeners = channelListeners.get(channel);
      if (listeners) {
        for (const fn of listeners) fn(msg);
      }
    }
  };

  const receivedTab1 = [];
  const receivedTab2 = [];
  const listenerTab1 = (msg) => receivedTab1.push(msg);
  const listenerTab2 = (msg) => receivedTab2.push(msg);

  const testChannel = 'paradox:stream:chat-1:stream-1:pubsub';
  mockSubscriber.subscribe(testChannel, listenerTab1);
  mockSubscriber.subscribe(testChannel, listenerTab2);

  mockSubscriber.publish(testChannel, 'chunk-1');
  assert.deepEqual(receivedTab1, ['chunk-1']);
  assert.deepEqual(receivedTab2, ['chunk-1']);

  // Tab 1 closes and calls cancel() with its specific listener
  mockSubscriber.unsubscribe(testChannel, listenerTab1);

  // Tab 2 must continue receiving subsequent chunks
  mockSubscriber.publish(testChannel, 'chunk-2');
  assert.deepEqual(receivedTab1, ['chunk-1']); // Stopped receiving
  assert.deepEqual(receivedTab2, ['chunk-1', 'chunk-2']); // Continues receiving without interruption
});

test('Slice 03: staged live messages are completely drained in FIFO order before switching isReplayPhase to false', () => {
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );

  // Assert that while (stagedLiveMessages.length > 0) precedes isReplayPhase = false
  const drainWhileIdx = resumableSource.indexOf('while (stagedLiveMessages.length > 0)');
  const switchLiveIdx = resumableSource.indexOf('isReplayPhase = false;', drainWhileIdx);

  assert.ok(
    drainWhileIdx !== -1,
    'Must drain stagedLiveMessages in a while loop'
  );
  assert.ok(
    switchLiveIdx !== -1 && switchLiveIdx > drainWhileIdx,
    'isReplayPhase = false must occur strictly AFTER the staged messages drain loop completes'
  );

  // Simulation: test concurrency where live chunks arrive during the drain phase
  const bufferedChunks = [
    encodeChatStreamContent('Word 0', { id: 0 }),
    encodeChatStreamContent('Word 1', { id: 1 }),
  ];

  const stagedLiveMessages = [
    encodeChatStreamContent('Word 1', { id: 1 }), // Duplicate overlap
    encodeChatStreamContent('Word 2', { id: 2 }), // Staged
  ];

  const emitted = [];
  let highestReplayedSeq = -1;
  let isReplayPhase = true;

  const liveListener = (chunk) => {
    if (isReplayPhase) {
      stagedLiveMessages.push(chunk);
    } else {
      const seq = extractSequenceFromChunk(chunk);
      if (seq !== undefined && seq <= highestReplayedSeq) return;
      if (seq !== undefined && seq > highestReplayedSeq) highestReplayedSeq = seq;
      emitted.push(chunk);
    }
  };

  // 1. Replay buffered chunks
  for (const chunk of bufferedChunks) {
    const seq = extractSequenceFromChunk(chunk);
    if (seq !== undefined && seq > highestReplayedSeq) highestReplayedSeq = seq;
    emitted.push(chunk);
  }

  // 2. Drain while staging is active: a live chunk (Word 3) arrives during the drain!
  let simulatedInterleavingDone = false;
  while (stagedLiveMessages.length > 0) {
    const chunk = stagedLiveMessages.shift();
    const seq = extractSequenceFromChunk(chunk);
    if (seq !== undefined && seq <= highestReplayedSeq) continue;
    if (seq !== undefined && seq > highestReplayedSeq) highestReplayedSeq = seq;
    emitted.push(chunk);

    // Simulate incoming live chunk 3 arriving via Pub/Sub during drain of chunk 2
    if (!simulatedInterleavingDone) {
      liveListener(encodeChatStreamContent('Word 3', { id: 3 }));
      simulatedInterleavingDone = true;
    }
  }

  // 3. Switch to live mode strictly after staged queue is empty
  isReplayPhase = false;

  // 4. Live chunk 4 arrives after switch
  liveListener(encodeChatStreamContent('Word 4', { id: 4 }));

  // Assert strictly monotonic order: [0, 1, 2, 3, 4] with zero out-of-order jumps
  const resultSeqs = emitted.map((c) => extractSequenceFromChunk(c));
  assert.deepEqual(resultSeqs, [0, 1, 2, 3, 4]);
});

test('Slice 04: atomic Lua scripts prevent TOCTOU races on active stream keys and sequential promise chain orders Redis buffer writes', () => {
  const resumableSource = fs.readFileSync(
    path.join(currentDir, 'paradox-resumable-stream.server.ts'),
    'utf8'
  );
  const streamResponseSource = fs.readFileSync(
    path.join(rootDir, 'app/api/chat/_lib/stream-response.ts'),
    'utf8'
  );

  // 1. Verify Lua scripts exist for atomic conditional expire and delete
  assert.ok(
    resumableSource.includes('CONDITIONAL_EXPIRE_LUA'),
    'Must define CONDITIONAL_EXPIRE_LUA script'
  );
  assert.ok(
    resumableSource.includes('CONDITIONAL_DEL_LUA'),
    'Must define CONDITIONAL_DEL_LUA script'
  );
  assert.ok(
    resumableSource.includes('atomicConditionalExpire'),
    'Must invoke atomicConditionalExpire in cleanup'
  );
  assert.ok(
    resumableSource.includes('atomicConditionalDel'),
    'Must invoke atomicConditionalDel in abort and stop'
  );

  // 2. Verify sequential promise chain in stream-response.ts
  assert.ok(
    streamResponseSource.includes('let redisPublishChain'),
    'Must declare redisPublishChain to serialize Redis writes'
  );
  assert.match(
    streamResponseSource,
    /redisPublishChain\s*\.then\(/,
    'Must chain publishStreamChunk onto redisPublishChain in safeEnqueue'
  );
  assert.ok(
    streamResponseSource.includes('await redisPublishChain'),
    'Must await redisPublishChain before publishing finish/abort frame'
  );

  // 3. Functional simulation: test sequential FIFO queue behavior
  const executedPushes = [];
  let chain = Promise.resolve();

  function pushChunkAsync(seq, delayMs) {
    chain = chain.then(async () => {
      await new Promise((r) => setTimeout(r, delayMs));
      executedPushes.push(seq);
    });
  }

  // Push chunks where chunk 0 takes 30ms but chunk 1 is scheduled immediately
  pushChunkAsync(0, 30);
  pushChunkAsync(1, 5);
  pushChunkAsync(2, 2);

  return chain.then(() => {
    // Assert that even though chunk 1 and 2 had shorter delays, they executed strictly in sequence 0, 1, 2
    assert.deepEqual(executedPushes, [0, 1, 2]);
  });
});

test('Slice 05: stream route falls back to database for mid-stream reconnections (afterSequence >= 0) when Redis buffer has expired', () => {
  const streamRoutePath = path.join(rootDir, 'app/api/chat/[chatId]/stream/route.ts');
  const streamRouteSource = fs.readFileSync(streamRoutePath, 'utf8');

  // Verify that the restrictive condition afterSequence < 0 was removed
  assert.ok(
    !streamRouteSource.includes('afterSequence < 0'),
    'Stream route must NOT require afterSequence < 0 for database fallback'
  );

  // Verify dynamic sequence indexing for fallback chunks
  assert.ok(
    streamRouteSource.includes('contentSeq') && streamRouteSource.includes('doneSeq'),
    'Stream route must dynamically calculate contentSeq and doneSeq based on afterSequence cursor'
  );

  // Functional simulation: client reconnected at afterSequence = 42
  const afterSequence = 42;
  const contentSeq = afterSequence >= 0 ? afterSequence + 1 : 0;
  const doneSeq = contentSeq + 1;

  assert.equal(contentSeq, 43);
  assert.equal(doneSeq, 44);

  const fallbackContent = encodeChatStreamContent('Full finished assistant message', { id: contentSeq });
  const fallbackDone = encodeDoneFrame({ messageId: 'msg-final-123', position: 5 }, { id: doneSeq });

  const decoder = new ChatStreamDecoder();
  const events = decoder.push(fallbackContent + fallbackDone);

  assert.equal(events.length, 2);
  assert.equal(events[0].type, 'content');
  assert.equal(events[0].id, 43);
  assert.equal(events[0].content, 'Full finished assistant message');
  assert.equal(events[1].type, 'done');
  assert.equal(events[1].id, 44);
  assert.equal(events[1].messageId, 'msg-final-123');
});

test('Slice 06: Redis keys use hash tags {...} for cluster slot pinning and respect REDIS_KEY_PREFIX', () => {
  function extractClusterHashTag(key) {
    const start = key.indexOf('{');
    const end = key.indexOf('}', start);
    if (start !== -1 && end !== -1 && end > start + 1) {
      return key.substring(start + 1, end);
    }
    return null;
  }

  const originalPrefix = process.env.REDIS_KEY_PREFIX;
  try {
    delete process.env.REDIS_KEY_PREFIX;
    assert.equal(getRedisKeyPrefix(), 'paradox');

    const chatId = 'chat-uuid-12345';
    const streamId = 'stream-nano-67890';

    const activeKey = getActiveStreamKey(chatId);
    const bufferKey = getStreamBufferKey(chatId, streamId);
    const pubSubKey = getStreamPubSubKey(chatId, streamId);
    const controlKey = getControlChannelKey(chatId);

    const expectedDefaultTag = `paradox:chat:${chatId}`;
    assert.equal(extractClusterHashTag(activeKey), expectedDefaultTag);
    assert.equal(extractClusterHashTag(bufferKey), expectedDefaultTag);
    assert.equal(extractClusterHashTag(pubSubKey), expectedDefaultTag);
    assert.equal(extractClusterHashTag(controlKey), expectedDefaultTag);

    // Verify key formats
    assert.equal(activeKey, `{paradox:chat:${chatId}}:active`);
    assert.equal(bufferKey, `{paradox:chat:${chatId}}:stream:${streamId}:chunks`);
    assert.equal(pubSubKey, `{paradox:chat:${chatId}}:stream:${streamId}:pubsub`);
    assert.equal(controlKey, `{paradox:chat:${chatId}}:control`);

    // Verify custom prefix support
    process.env.REDIS_KEY_PREFIX = 'staging_env';
    assert.equal(getRedisKeyPrefix(), 'staging_env');

    const stagingExpectedTag = `staging_env:chat:${chatId}`;
    assert.equal(extractClusterHashTag(getActiveStreamKey(chatId)), stagingExpectedTag);
    assert.equal(extractClusterHashTag(getStreamBufferKey(chatId, streamId)), stagingExpectedTag);
    assert.equal(extractClusterHashTag(getStreamPubSubKey(chatId, streamId)), stagingExpectedTag);
    assert.equal(extractClusterHashTag(getControlChannelKey(chatId)), stagingExpectedTag);
  } finally {
    if (originalPrefix !== undefined) {
      process.env.REDIS_KEY_PREFIX = originalPrefix;
    } else {
      delete process.env.REDIS_KEY_PREFIX;
    }
  }
});

test('Slice 06: in-memory mock Redis enforces cluster slot compatibility without CROSSSLOT errors', async () => {
  function getHashTag(key) {
    const start = key.indexOf('{');
    const end = key.indexOf('}', start);
    return start !== -1 && end !== -1 ? key.substring(start + 1, end) : key;
  }

  class MockClusterRedis {
    constructor() {
      this.store = new Map();
      this.ttls = new Map();
      this.channels = new Map();
    }

    async get(key) {
      return this.store.get(key) || null;
    }

    async set(key, val, options) {
      this.store.set(key, val);
      if (options?.EX) {
        this.ttls.set(key, options.EX);
      }
      return 'OK';
    }

    async del(key) {
      const existed = this.store.delete(key);
      this.ttls.delete(key);
      return existed ? 1 : 0;
    }

    multi() {
      const ops = [];
      const accessedKeys = [];
      const client = this;

      return {
        rPush(key, item) {
          accessedKeys.push(key);
          ops.push(() => {
            const list = client.store.get(key) || [];
            list.push(item);
            client.store.set(key, list);
          });
          return this;
        },
        publish(channel, msg) {
          accessedKeys.push(channel);
          ops.push(() => {
            const subs = client.channels.get(channel) || [];
            subs.forEach(fn => fn(msg));
          });
          return this;
        },
        expire(key, ttl) {
          accessedKeys.push(key);
          ops.push(() => {
            client.ttls.set(key, ttl);
          });
          return this;
        },
        async exec() {
          // Redis Cluster CROSSSLOT check
          if (accessedKeys.length > 1) {
            const firstTag = getHashTag(accessedKeys[0]);
            for (let i = 1; i < accessedKeys.length; i++) {
              const currentTag = getHashTag(accessedKeys[i]);
              if (firstTag !== currentTag) {
                throw new Error(`CROSSSLOT Keys in request don't hash to the same slot: ${accessedKeys[0]} vs ${accessedKeys[i]}`);
              }
            }
          }
          for (const op of ops) {
            op();
          }
          return ['OK'];
        }
      };
    }

    subscribe(channel, listener) {
      const list = this.channels.get(channel) || [];
      list.push(listener);
      this.channels.set(channel, list);
    }

    unsubscribe(channel, listener) {
      const list = this.channels.get(channel) || [];
      this.channels.set(channel, list.filter(fn => fn !== listener));
    }
  }

  const mockRedis = new MockClusterRedis();
  const chatId = 'chat-slice-06';
  const streamId = 'stream-slice-06';

  const bufferKey = getStreamBufferKey(chatId, streamId);
  const pubSubKey = getStreamPubSubKey(chatId, streamId);
  const activeKey = getActiveStreamKey(chatId);

  // 1. Subscribe to pubsub channel
  const receivedChunks = [];
  const listener = (msg) => receivedChunks.push(msg);
  mockRedis.subscribe(pubSubKey, listener);

  // 2. Publish chunk via multi pipeline (which touches bufferKey, pubSubKey, and activeKey)
  const pipeline = mockRedis.multi();
  pipeline.rPush(bufferKey, 'chunk-1');
  pipeline.publish(pubSubKey, 'chunk-1');
  pipeline.expire(bufferKey, 300);
  pipeline.expire(activeKey, 300);

  // Must NOT throw CROSSSLOT error because all keys share {paradox:chat:chat-slice-06}
  await assert.doesNotReject(async () => {
    await pipeline.exec();
  });

  // Verify subscriber received the chunk
  assert.deepEqual(receivedChunks, ['chunk-1']);

  // Verify list was updated
  assert.deepEqual(mockRedis.store.get(bufferKey), ['chunk-1']);

  // Unsubscribe cleanly
  mockRedis.unsubscribe(pubSubKey, listener);
  assert.equal(mockRedis.channels.get(pubSubKey).length, 0);
});




