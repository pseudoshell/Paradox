import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ChatExecutionValidationError,
  ChatOutputLimitError,
  DurableChatOutput,
  MAX_DURABLE_CHAT_OUTPUT_BYTES,
  isChatStreamInterruption,
  parseCloudChatExecutionReference,
} from './execution-contract.ts';

const chatId = '01900000-0000-7000-8000-000000009001';
const runId = '01900000-0000-7000-8000-000000009002';

test('parses only the two opaque cloud execution identifiers', () => {
  assert.deepEqual(parseCloudChatExecutionReference({ chatId, runId }), {
    chatId,
    runId,
  });
  assert.throws(
    () => parseCloudChatExecutionReference({ chatId, runId, provider: 'google' }),
    ChatExecutionValidationError,
  );
  assert.throws(
    () => parseCloudChatExecutionReference({ chatId: 'local-chat', runId }),
    ChatExecutionValidationError,
  );
});

test('bounds durable output by UTF-8 bytes across stream chunk boundaries', () => {
  const output = new DurableChatOutput();
  output.append('a');
  output.append('\ud83d');
  output.append('\ude80');
  assert.equal(output.toString(), 'a🚀');
  assert.equal(output.byteLength, 5);

  const full = new DurableChatOutput();
  full.append('x'.repeat(MAX_DURABLE_CHAT_OUTPUT_BYTES));
  assert.throws(() => full.append('!'), ChatOutputLimitError);
  assert.equal(full.byteLength, MAX_DURABLE_CHAT_OUTPUT_BYTES);
});

test('classifies request aborts without treating ordinary failures as cancellation', () => {
  const controller = new AbortController();
  controller.abort();
  assert.equal(isChatStreamInterruption(new Error('provider failed'), controller.signal), true);
  assert.equal(isChatStreamInterruption(new Error('provider failed')), false);

  const interruption = new Error('interrupted');
  interruption.name = 'ChatStreamInterruptedError';
  assert.equal(isChatStreamInterruption(interruption), true);
});
