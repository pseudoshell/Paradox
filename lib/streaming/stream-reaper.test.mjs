import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REAP_STALE_AFTER_MS,
  contentFromFrames,
  reapStaleStreams,
} from './stream-reaper.ts';

/**
 * A Redis stand-in with the three keys the sweep touches: the active pointer,
 * the stream buffer, and the liveness mark. Everything else is recorded.
 */
function createFakeRedis({ streams = [], alive = new Set(), buffers = {} } = {}) {
  const zset = new Map(streams.map((entry) => [entry.chatId, entry.startedAt]));
  const published = [];
  const publisher = {
    async zRangeByScore(_key, _min, max) {
      return [...zset.entries()]
        .filter(([, score]) => score <= Number(max))
        .map(([chatId]) => chatId);
    },
    async zAdd(_key, entry) { zset.set(entry.value, entry.score); return 1; },
    async zRem(_key, member) { zset.delete(member); return 1; },
    async get(key) {
      const chatId = [...zset.keys()].find((id) => key.includes(id));
      if (key.endsWith(':active') && chatId) {
        const stream = streams.find((entry) => entry.chatId === chatId);
        return JSON.stringify({ streamId: stream.streamId, startedAt: stream.startedAt, modelId: stream.modelId, actorId: stream.actorId, workspaceId: stream.workspaceId });
      }
      if (key.endsWith(':alive')) {
        const chatId = [...zset.keys()].find((id) => key.includes(id));
        return alive.has(chatId) ? '1' : null;
      }
      return null;
    },
    async lRange(key) {
      const chatId = [...zset.keys()].find((id) => key.includes(id));
      return chatId && buffers[chatId] ? buffers[chatId] : [];
    },
    async eval() { return 1; },
    async del() { return 1; },
    async expire() { return 1; },
    multi() {
      const batch = [];
      const pipeline = {
        rPush(_key, frame) { batch.push({ type: 'rpush', frame }); return pipeline; },
        publish(channel, message) { published.push({ channel, message }); batch.push({ type: 'publish' }); return pipeline; },
        expire() { return pipeline; },
        exec: async () => batch,
      };
      return pipeline;
    },
    async publish(channel, message) { published.push({ channel, message }); return 1; },
  };
  return { publisher, subscriber: { async subscribe() {}, async unsubscribe() {} }, published, zset };
}

const contentFrame = (id, text) => `id: ${id}\nevent: content\ndata: ${JSON.stringify(text)}\n\n`;
const doneFrame = (id) => `id: ${id}\nevent: done\ndata: {}\n\n`;

test('a dead stream is written to the chat before it is closed', async () => {
  const startedAt = Date.now() - REAP_STALE_AFTER_MS - 1_000;
  const clients = createFakeRedis({
    streams: [{ chatId: 'chat-a', streamId: 's1', startedAt, modelId: 'mercury-3', actorId: 'actor-1', workspaceId: 'ws-1' }],
    buffers: { 'chat-a': [contentFrame(0, 'Half an '), contentFrame(1, 'answer.')] },
  });
  const persisted = [];

  const summary = await reapStaleStreams({ clients, persist: async (candidate) => { persisted.push(candidate); } });

  assert.equal(summary.reaped, 1);
  assert.deepEqual(persisted, [{
    chatId: 'chat-a',
    content: 'Half an answer.',
    modelId: 'mercury-3',
    streamId: 's1',
    actorId: 'actor-1',
    workspaceId: 'ws-1',
  }]);
  assert.ok(clients.published.some(({ message }) => message.includes('event: error')), 'attached readers are told');
  assert.equal(clients.zset.has('chat-a'), false, 'the index entry is released');
});

test('a live stream is left alone even if its index score is old', async () => {
  const startedAt = Date.now() - REAP_STALE_AFTER_MS - 1_000;
  const clients = createFakeRedis({
    streams: [{ chatId: 'chat-b', streamId: 's2', startedAt }],
    buffers: { 'chat-b': [contentFrame(0, 'working')] },
    alive: new Set(['chat-b']),
  });
  const persisted = [];

  const summary = await reapStaleStreams({ clients, persist: async (candidate) => { persisted.push(candidate); } });

  assert.equal(summary.reaped, 0);
  assert.equal(summary.skippedLive, 1);
  assert.deepEqual(persisted, []);
  assert.ok(clients.zset.get('chat-b') > startedAt, 'its score is moved forward');
});

test('a stream that already ended is not reaped', async () => {
  const startedAt = Date.now() - REAP_STALE_AFTER_MS - 1_000;
  const clients = createFakeRedis({
    streams: [{ chatId: 'chat-c', streamId: 's3', startedAt }],
    buffers: { 'chat-c': [contentFrame(0, 'done'), doneFrame(1)] },
    alive: new Set(['chat-c']),
  });

  const summary = await reapStaleStreams({ clients, persist: async () => {} });
  assert.equal(summary.reaped, 0);
});

test('a fresh stream is not a candidate at all', async () => {
  const clients = createFakeRedis({
    streams: [{ chatId: 'chat-d', streamId: 's4', startedAt: Date.now() - 1_000 }],
    buffers: { 'chat-d': [contentFrame(0, 'just started')] },
  });

  const summary = await reapStaleStreams({ clients, persist: async () => {} });
  assert.deepEqual(summary, { reaped: 0, skippedLive: 0, dropped: 0 });
});

test('an index entry with no pointer is dropped', async () => {
  const startedAt = Date.now() - REAP_STALE_AFTER_MS - 1_000;
  const clients = createFakeRedis({ streams: [{ chatId: 'chat-e', streamId: 's5', startedAt }] });
  // Simulate a pointer that expired before the sweep ran.
  clients.publisher.get = async () => null;

  const summary = await reapStaleStreams({ clients, persist: async () => {} });
  assert.equal(summary.dropped, 1);
  assert.equal(clients.zset.has('chat-e'), false);
});

test('recovers the answer from frames, preferring a replacement frame', () => {
  const frames = [
    contentFrame(0, 'partial'),
    `id: 1\nevent: message\ndata: ${JSON.stringify('the whole answer')}\n\n`,
    contentFrame(2, ' and more.'),
  ];

  assert.equal(contentFromFrames(frames), 'the whole answer and more.');
  assert.equal(contentFromFrames([]), '');
});
