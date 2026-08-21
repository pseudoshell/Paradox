import assert from 'node:assert/strict';
import test from 'node:test';

import {
  iterateRunEventStream,
  RunEventStreamInvariantError,
} from './event-stream.ts';

const baseRun = {
  attempt: 1,
  cancellationRequestedAt: null,
  chatId: '01900000-0000-7000-8000-000000003001',
  checkpoint: {},
  createdAt: '2026-08-09T00:00:00.000Z',
  errorCode: null,
  errorMessage: null,
  id: '01900000-0000-7000-8000-000000005001',
  idempotencyKey: 'run-key',
  initiatedByActorId: '01900000-0000-7000-8000-000000001001',
  modelId: 'test-model',
  nextEventSequence: 1,
  operationType: 'chat',
  outputMessageId: null,
  provider: 'test',
  requestHash: 'hash',
  requestMessageId: null,
  startedAt: null,
  status: 'running',
  terminalAt: null,
  updatedAt: '2026-08-09T00:00:00.000Z',
  usage: {},
  workflowExecutionId: null,
  workspaceId: '01900000-0000-7000-8000-000000002001',
};

function event(sequence, type = 'message.delta') {
  return {
    attempt: 1,
    commandHash: null,
    id: `01900000-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    occurredAt: '2026-08-09T00:00:00.000Z',
    payload: { sequence },
    producer: 'paradox.test',
    producerEventId: `event-${sequence}`,
    runId: baseRun.id,
    schemaVersion: 1,
    sequence,
    traceId: null,
    type,
    workspaceId: baseRun.workspaceId,
  };
}

test('replays every backlog page in order before closing a terminal run', async () => {
  const events = [1, 2, 3, 4, 5].map(value => event(value));
  const cursors = [];
  const source = {
    async listEvents(afterSequence, limit) {
      cursors.push(afterSequence);
      const remaining = events.filter(item => item.sequence > afterSequence);
      const items = remaining.slice(0, limit);
      return {
        items,
        nextSequence: remaining.length > limit ? items.at(-1).sequence : null,
      };
    },
    async readRun() {
      return { ...baseRun, status: 'succeeded' };
    },
  };

  const frames = [];
  for await (const frame of iterateRunEventStream(source, {
    afterSequence: 0,
    initialRun: { ...baseRun, status: 'succeeded' },
    pageSize: 2,
    signal: new AbortController().signal,
  })) {
    frames.push(frame);
  }

  assert.deepEqual(cursors, [0, 2, 4, 5]);
  assert.deepEqual(
    frames.filter(frame => frame.startsWith('id:')).map(frame => frame.match(/^id: (\d+)/m)[1]),
    ['1', '2', '3', '4', '5'],
  );
});

test('resumes strictly after the acknowledged reconnect cursor', async () => {
  const events = [1, 2, 3, 4].map(value => event(value));
  const source = {
    async listEvents(afterSequence) {
      return {
        items: events.filter(item => item.sequence > afterSequence),
        nextSequence: null,
      };
    },
    async readRun() {
      return { ...baseRun, status: 'succeeded' };
    },
  };

  const frames = [];
  for await (const frame of iterateRunEventStream(source, {
    afterSequence: 2,
    initialRun: { ...baseRun, status: 'succeeded' },
    signal: new AbortController().signal,
  })) {
    frames.push(frame);
  }

  assert.deepEqual(
    frames.filter(frame => frame.startsWith('id:')).map(frame => frame.match(/^id: (\d+)/m)[1]),
    ['3', '4'],
  );
});

test('tails an event committed after the stream opens and drains before close', async () => {
  const events = [];
  let status = 'running';
  let waits = 0;
  const source = {
    async listEvents(afterSequence) {
      return {
        items: events.filter(item => item.sequence > afterSequence),
        nextSequence: null,
      };
    },
    async readRun() {
      return { ...baseRun, status };
    },
  };
  const waitForWake = async () => {
    waits += 1;
    events.push(event(1, 'run.succeeded'));
    status = 'succeeded';
  };

  const frames = [];
  for await (const frame of iterateRunEventStream(source, {
    afterSequence: 0,
    initialRun: baseRun,
    signal: new AbortController().signal,
    waitForWake,
  })) {
    frames.push(frame);
  }

  assert.equal(waits, 1);
  assert.equal(frames.some(frame => frame.includes('event: run.succeeded')), true);
});

test('emits heartbeats while idle and exits promptly when aborted', async () => {
  const abortController = new AbortController();
  let now = 0;
  const source = {
    async listEvents() {
      return { items: [], nextSequence: null };
    },
    async readRun() {
      return baseRun;
    },
  };
  const iterator = iterateRunEventStream(source, {
    afterSequence: 0,
    heartbeatMs: 1_000,
    initialRun: baseRun,
    maxIdleMs: 1_000,
    minIdleMs: 1_000,
    now: () => now,
    signal: abortController.signal,
    waitForWake: async delayMs => { now += delayMs; },
  });

  assert.equal((await iterator.next()).value, 'retry: 1000\n\n');
  assert.equal((await iterator.next()).value, ': heartbeat\n\n');
  abortController.abort();
  assert.equal((await iterator.next()).done, true);
});

test('fails closed when a repository page is unordered', async () => {
  const source = {
    async listEvents() {
      return { items: [event(2), event(1)], nextSequence: null };
    },
    async readRun() {
      return baseRun;
    },
  };
  const iterator = iterateRunEventStream(source, {
    afterSequence: 0,
    initialRun: baseRun,
    signal: new AbortController().signal,
  });

  await iterator.next();
  await assert.rejects(() => iterator.next(), RunEventStreamInvariantError);
});
