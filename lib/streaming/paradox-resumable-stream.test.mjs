import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isRedisConfigured,
  getRedisStreamClients,
  resetRedisStreamClients,
} from './redis-stream-client.server.ts';
import {
  DONE_FRAME,
  registerActiveStream,
  stopActiveStream,
  getActiveStreamMetadata,
  createResumedStreamResponse,
  publishStreamChunk,
  finishStreamPublishing,
} from './paradox-resumable-stream.server.ts';
import {
  ChatStreamDecoder,
  encodeChatStreamContent,
} from './chat-stream-protocol.ts';

test('DONE_FRAME conforms to valid SSE format', () => {
  assert.equal(DONE_FRAME.startsWith('event: done'), true);
  assert.equal(DONE_FRAME.endsWith('\n\n'), true);
});

test('isRedisConfigured returns false when REDIS_URL is not set', () => {
  const originalUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    assert.equal(isRedisConfigured(), false);
  } finally {
    if (originalUrl !== undefined) {
      process.env.REDIS_URL = originalUrl;
    }
  }
});

test('getRedisStreamClients gracefully returns null when REDIS_URL is empty', async () => {
  const originalUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    const clients = await getRedisStreamClients();
    assert.equal(clients, null);
  } finally {
    if (originalUrl !== undefined) {
      process.env.REDIS_URL = originalUrl;
    }
  }
});

test('createResumedStreamResponse returns null without errors when Redis is not available', async () => {
  const originalUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    const response = await createResumedStreamResponse('test-chat-uuid-123');
    assert.equal(response, null);
  } finally {
    if (originalUrl !== undefined) {
      process.env.REDIS_URL = originalUrl;
    }
  }
});

test('local registration and stop triggers abort controller', async () => {
  const chatId = 'local-test-chat-456';
  const streamId = 'local-test-stream-789';
  const controller = new AbortController();

  assert.equal(controller.signal.aborted, false);

  const cleanup = await registerActiveStream(chatId, streamId, controller);

  // Trigger stop on the local active stream
  const stopped = await stopActiveStream(chatId);
  assert.equal(stopped, true);
  assert.equal(controller.signal.aborted, true);

  await cleanup();
});

test('publishStreamChunk and finishStreamPublishing operate safely without Redis without throwing', async () => {
  const originalUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    await assert.doesNotReject(async () => {
      await publishStreamChunk('test-chat', 'test-stream', encodeChatStreamContent('sample text'));
      await finishStreamPublishing('test-chat', 'test-stream');
    });
  } finally {
    if (originalUrl !== undefined) {
      process.env.REDIS_URL = originalUrl;
    }
  }
});

test('Slice 02: getRedisStreamClients serializes concurrent connections via shared mutex promise without crashing', async () => {
  const originalUrl = process.env.REDIS_URL;
  const originalRetries = process.env.REDIS_MAX_RECONNECT_RETRIES;
  await resetRedisStreamClients();

  try {
    // Point to an unreachable port to trigger connection attempt with 0 background retries for fast test execution
    process.env.REDIS_URL = 'redis://127.0.0.1:59999';
    process.env.REDIS_MAX_RECONNECT_RETRIES = '0';

    // Dispatch 10 parallel connection attempts simultaneously
    const attempts = Array.from({ length: 10 }, () => getRedisStreamClients());
    const results = await Promise.all(attempts);

    // All 10 must resolve to null cleanly without throwing unhandled "Socket already opened"
    assert.equal(results.length, 10);
    for (const res of results) {
      assert.equal(res, null);
    }

    // Verify recovery: subsequent request does not get stuck in zombie state and retries cleanly
    const retryResult = await getRedisStreamClients();
    assert.equal(retryResult, null);
  } finally {
    await resetRedisStreamClients();
    if (originalRetries !== undefined) {
      process.env.REDIS_MAX_RECONNECT_RETRIES = originalRetries;
    } else {
      delete process.env.REDIS_MAX_RECONNECT_RETRIES;
    }
    if (originalUrl !== undefined) {
      process.env.REDIS_URL = originalUrl;
    } else {
      delete process.env.REDIS_URL;
    }
  }
});

