import assert from 'node:assert/strict';
import test from 'node:test';

import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';
import {
  RunValidationError,
  parseAppendRunEventRequest,
  parseListRunEventsQuery,
  parseTransitionRunRequest,
} from './validation.ts';

const runId = '01900000-0000-7000-8000-000000004001';

test('normalizes a bounded idempotent run event', () => {
  assert.deepEqual(
    parseAppendRunEventRequest({
      attempt: 1,
      payload: { delta: 'hello' },
      producer: 'paradox.chat',
      producerEventId: 'provider-event-1',
      runId,
      type: 'content.delta',
    }),
    {
      attempt: 1,
      payload: { delta: 'hello' },
      producer: 'paradox.chat',
      producerEventId: 'provider-event-1',
      runId,
      traceId: null,
      type: 'content.delta',
    },
  );
  assert.throws(
    () => parseAppendRunEventRequest({
      attempt: 1,
      payload: { unsafe: 1n },
      producer: 'Paradox Chat',
      producerEventId: 'event',
      runId,
      type: 'delta',
    }),
    RunValidationError,
  );
});

test('accepts only legal guarded lifecycle transitions', () => {
  const request = parseTransitionRunRequest({
    attempt: 1,
    expectedStatus: 'queued',
    payload: { source: 'worker' },
    producer: 'paradox.chat',
    producerEventId: 'start-1',
    runId,
    status: 'running',
    type: 'run.started',
  });
  assert.equal(request.status, 'running');
  assert.equal(request.checkpoint, null);
  assert.equal(request.outputContent, null);

  assert.throws(
    () => parseTransitionRunRequest({
      attempt: 1,
      errorMessage: 'missing stable code',
      expectedStatus: 'running',
      producer: 'paradox.chat',
      producerEventId: 'fail-1',
      runId,
      status: 'failed',
      type: 'run.failed',
    }),
    RunValidationError,
  );
  assert.throws(
    () => parseTransitionRunRequest({
      attempt: 1,
      expectedStatus: 'succeeded',
      producer: 'paradox.chat',
      producerEventId: 'restart-1',
      runId,
      status: 'running',
      type: 'run.started',
    }),
    RunValidationError,
  );
});

test('transition fingerprints bind output and lifecycle state', async () => {
  const base = parseTransitionRunRequest({
    attempt: 1,
    expectedStatus: 'running',
    outputContent: 'complete answer',
    payload: { usageAvailable: true },
    producer: 'paradox.chat',
    producerEventId: 'complete-1',
    runId,
    status: 'succeeded',
    type: 'run.succeeded',
    usage: { outputTokens: 12 },
  });
  const first = await computeCanonicalSha256(base);
  const second = await computeCanonicalSha256({ ...base, outputContent: 'changed' });
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.notEqual(first, second);
});

test('applies bounded replay pagination defaults', () => {
  assert.deepEqual(parseListRunEventsQuery({ runId }), {
    afterSequence: 0,
    limit: 100,
    runId,
  });
  assert.throws(
    () => parseListRunEventsQuery({ limit: 501, runId }),
    RunValidationError,
  );
  assert.throws(
    () => parseListRunEventsQuery({ afterSequence: -1, runId }),
    RunValidationError,
  );
});

test('validates standard namespaced W08 protocol event types', () => {
  const standardTypes = [
    'run.accepted',
    'run.started',
    'run.waiting',
    'run.progress',
    'message.delta',
    'message.checkpoint',
    'tool.started',
    'tool.completed',
    'tool.failed',
    'artifact.started',
    'artifact.delta',
    'artifact.checkpoint',
    'artifact.completed',
    'artifact.failed',
    'run.succeeded',
    'run.failed',
    'run.cancel_requested',
    'run.cancelled',
  ];

  for (const type of standardTypes) {
    const result = parseAppendRunEventRequest({
      attempt: 1,
      payload: { test: true },
      producer: 'paradox.chat',
      producerEventId: `event-${type}`,
      runId,
      type,
    });
    assert.equal(result.type, type);
  }
});

test('enforces 32 KiB payload size limit on run events', () => {
  const oversizedString = 'x'.repeat(33 * 1024);
  assert.throws(
    () =>
      parseAppendRunEventRequest({
        attempt: 1,
        payload: { overflow: oversizedString },
        producer: 'paradox.chat',
        producerEventId: 'overflow-1',
        runId,
        type: 'message.delta',
      }),
    RunValidationError,
  );
});

