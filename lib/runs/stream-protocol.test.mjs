import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatSseEvent,
  formatSseHeartbeat,
  formatSseRetry,
  InvalidReplayCursorError,
  parseReplayCursor,
} from './stream-protocol.ts';

const mockEvent = {
  attempt: 1,
  commandHash: null,
  id: '01900000-0000-7000-8000-000000006001',
  occurredAt: '2026-08-06T15:00:00.000Z',
  payload: { delta: 'Hello W08' },
  producer: 'paradox.chat',
  producerEventId: 'evt-1',
  runId: '01900000-0000-7000-8000-000000005001',
  schemaVersion: 1,
  sequence: 42,
  traceId: null,
  type: 'message.delta',
  workspaceId: '01900000-0000-7000-8000-000000002001',
};

test('formatSseEvent formats compliant SSE frames with id, event, and data lines', () => {
  const formatted = formatSseEvent(mockEvent);
  assert.equal(
    formatted,
    'id: 42\nevent: message.delta\ndata: {"delta":"Hello W08"}\n\n',
  );
});

test('formatSseHeartbeat produces valid SSE comment ping frame', () => {
  assert.equal(formatSseHeartbeat(), ': heartbeat\n\n');
  assert.equal(formatSseRetry(1000), 'retry: 1000\n\n');
});

test('parseReplayCursor parses header and query param with proper defaults', () => {
  assert.equal(parseReplayCursor(null, null), 0);
  assert.equal(parseReplayCursor('15', null), 15);
  assert.equal(parseReplayCursor(null, '25'), 25);
  assert.equal(parseReplayCursor('15', '25'), 15);
  assert.throws(() => parseReplayCursor('invalid', null), InvalidReplayCursorError);
  assert.throws(() => parseReplayCursor('-5', null), InvalidReplayCursorError);
  assert.throws(() => parseReplayCursor('1junk', null), InvalidReplayCursorError);
  assert.throws(
    () => parseReplayCursor('9007199254740992', null),
    InvalidReplayCursorError,
  );
  assert.throws(
    () => parseReplayCursor('invalid', null),
    error => error.code === 'INVALID_RUN_REQUEST' && error.status === 400,
  );
});
