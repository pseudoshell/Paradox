import assert from 'node:assert/strict';
import test from 'node:test';
import { createResumedStreamResponse } from './paradox-resumable-stream.server.ts';

/**
 * A Redis stand-in that behaves like the real keys: one active pointer, one
 * buffer, one liveness mark. Enough to exercise the resume path's decisions.
 */
function createFakeRedis({ buffered = [], alive = true, streamId = 'stream-1' } = {}) {
  const metadata = { streamId, startedAt: Date.now() };
  const publisher = {
    async get(key) {
      if (key.endsWith(':active')) return JSON.stringify(metadata);
      if (key.endsWith(':alive')) return alive ? String(Date.now()) : null;
      return null;
    },
    async lLen() { return buffered.length; },
    async lRange(_key, start) { return buffered.slice(Math.max(0, start)); },
    async del() { return 1; },
    async publish() { return 0; },
  };
  const subscriber = {
    async subscribe() { return 1; },
    async unsubscribe() { return 0; },
  };
  return { publisher, subscriber };
}

async function readAll(response, deadlineMs = 1_500) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const readUntilClosed = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  })();
  const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), deadlineMs));
  const outcome = await Promise.race([readUntilClosed.then(() => 'closed'), timeout]);
  if (outcome === 'timeout') await reader.cancel().catch(() => {});
  return { text, outcome };
}

const contentFrame = (id, text) => `id: ${id}\nevent: content\ndata: ${JSON.stringify(text)}\n\n`;
const doneFrame = (id) => `id: ${id}\nevent: done\ndata: {}\n\n`;

test('replays the buffer from the cursor and closes on the closing frame', async () => {
  const clients = createFakeRedis({
    buffered: [contentFrame(0, 'Hel'), contentFrame(1, 'lo'), doneFrame(2)],
  });
  const response = await createResumedStreamResponse('chat-1', { afterSequence: 0 }, undefined, clients);
  assert.ok(response, 'a resume exists while the stream is registered');

  const { text, outcome } = await readAll(response);
  assert.equal(outcome, 'closed', 'the buffer already ended, so the reader is closed');
  assert.ok(text.includes('"lo"'), 'replays frames after the cursor');
  assert.ok(!text.includes('"Hel"'), 'does not replay frames the reader already had');
  assert.ok(text.includes('event: done'), 'passes the closing frame through');
});

test('a stream with no live generator ends instead of holding the reader', async () => {
  const clients = createFakeRedis({
    buffered: [contentFrame(0, 'half an answer')],
    alive: false,
  });
  const response = await createResumedStreamResponse('chat-2', { afterSequence: -1 }, undefined, clients);
  assert.ok(response);

  const { text, outcome } = await readAll(response);
  assert.equal(outcome, 'closed', 'a dead generator must not become an infinite heartbeat');
  assert.ok(text.includes('half an answer'), 'keeps the work that did arrive');
  assert.ok(text.includes('event: error'), 'tells the reader the turn ended');
});

test('a cursor past the buffer replays nothing rather than crashing', async () => {
  const clients = createFakeRedis({
    buffered: [contentFrame(0, 'x'), doneFrame(1)],
    alive: false,
  });
  const response = await createResumedStreamResponse('chat-3', { afterSequence: 9_999 }, undefined, clients);
  assert.ok(response);

  const { text, outcome } = await readAll(response);
  assert.equal(outcome, 'closed');
  assert.ok(!text.includes('event: content'), 'no frames are replayed from beyond the buffer');
});

test('a live stream keeps the reader attached', async () => {
  const clients = createFakeRedis({
    buffered: [contentFrame(0, 'still going')],
    alive: true,
  });
  const response = await createResumedStreamResponse('chat-4', { afterSequence: -1 }, undefined, clients);
  assert.ok(response);

  const { text, outcome } = await readAll(response, 700);
  assert.equal(outcome, 'timeout', 'an alive stream stays open for what comes next');
  assert.ok(text.includes('still going'));
  assert.ok(!text.includes('event: error'), 'nothing is declared dead');
});

test('no active stream is not a resume', async () => {
  const clients = {
    publisher: { async get() { return null; } },
    subscriber: {},
  };
  const response = await createResumedStreamResponse('chat-5', { afterSequence: -1 }, undefined, clients);
  assert.equal(response, null);
});
