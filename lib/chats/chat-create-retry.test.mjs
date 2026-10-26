import assert from 'node:assert/strict';
import test from 'node:test';
import { isRetryableChatRequestError, withChatCreateRetry } from './create-retry.ts';

function apiError({ status, retryable = false }) {
  const error = new Error('The chat operation could not be completed.');
  error.name = 'CloudChatApiError';
  error.status = status;
  error.retryable = retryable;
  return error;
}

test('returns the first successful result without retrying', async () => {
  let calls = 0;
  const value = await withChatCreateRetry(async () => {
    calls += 1;
    return 'chat-1';
  });
  assert.equal(value, 'chat-1');
  assert.equal(calls, 1);
});

test('retries once when the failure is transient', async () => {
  for (const failure of [apiError({ status: 503 }), apiError({ status: 429 }), apiError({ status: 0, retryable: true })]) {
    let calls = 0;
    const value = await withChatCreateRetry(async () => {
      calls += 1;
      if (calls === 1) throw failure;
      return 'chat-2';
    });
    assert.equal(value, 'chat-2');
    assert.equal(calls, 2);
  }
});

test('surfaces a permanent failure immediately', async () => {
  for (const failure of [apiError({ status: 400 }), apiError({ status: 401 }), apiError({ status: 403 }), apiError({ status: 404, code: 'CHAT_NOT_FOUND' })]) {
    let calls = 0;
    await assert.rejects(
      withChatCreateRetry(async () => {
        calls += 1;
        throw failure;
      }),
      error => error === failure,
    );
    assert.equal(calls, 1);
  }
});

test('rethrows when the retry also fails', async () => {
  let calls = 0;
  const second = apiError({ status: 500 });
  await assert.rejects(
    withChatCreateRetry(async () => {
      calls += 1;
      throw calls === 1 ? apiError({ status: 500 }) : second;
    }),
    error => error === second,
  );
  assert.equal(calls, 2);
});

test('never retries an error that is not a chat API failure', async () => {
  const failure = new TypeError('fetch failed');
  let calls = 0;
  await assert.rejects(
    withChatCreateRetry(async () => {
      calls += 1;
      throw failure;
    }),
    error => error === failure,
  );
  assert.equal(calls, 1);
});

test('classifies only transient transport failures as retryable', () => {
  assert.equal(isRetryableChatRequestError(apiError({ status: 0 })), true);
  assert.equal(isRetryableChatRequestError(apiError({ status: 429 })), true);
  assert.equal(isRetryableChatRequestError(apiError({ status: 500 })), true);
  assert.equal(isRetryableChatRequestError(apiError({ status: 200, retryable: true })), true);
  assert.equal(isRetryableChatRequestError(apiError({ status: 400 })), false);
  assert.equal(isRetryableChatRequestError(apiError({ status: 404 })), false);
  assert.equal(isRetryableChatRequestError(new Error('nope')), false);
  assert.equal(isRetryableChatRequestError(null), false);
});
