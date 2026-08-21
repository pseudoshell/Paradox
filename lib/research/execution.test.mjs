import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ResearchExecutionContractError,
  ResearchTaskExecutor,
  ResearchTaskExecutionError,
} from './execution.ts';

const ids = {
  actor: '01900000-0000-7000-8000-000000001001',
    chat: '01900000-0000-7000-8000-000000003001',
  message: '01900000-0000-7000-8000-000000003002',
  run: '01900000-0000-7000-8000-000000004001',
  workspace: '01900000-0000-7000-8000-000000002001',
};
const payload = {
  actorId: ids.actor,
  attempt: 1,
  chatId: ids.chat,
  runId: ids.run,
  schemaVersion: 1,
  workspaceId: ids.workspace,
};

function createRun(status = 'running') {
  return {
    attempt: 1, cancellationRequestedAt: null, chatId: ids.chat, checkpoint: {},
    credentialId: null, credentialSource: 'platform',
    createdAt: '2026-08-09T00:00:00Z', errorCode: null, errorMessage: null,
    id: ids.run, idempotencyKey: 'research-1', initiatedByActorId: ids.actor,
    modelId: 'gemini-2.5-flash', nextEventSequence: 2,
    operationType: 'research', outputMessageId: ids.message, provider: 'google',
    requestHash: 'a'.repeat(64), requestMessageId: ids.message,
    startedAt: '2026-08-09T00:00:00Z', status, terminalAt: null,
    updatedAt: '2026-08-09T00:00:00Z', usage: {},
    workflowExecutionId: 'run_worker_1', workspaceId: ids.workspace,
  };
}

function createHarness({ run = createRun(), messages, synthesize } = {}) {
  const calls = [];
  const session = {
    payload,
    run,
    scope: { actorId: ids.actor, workspaceId: ids.workspace },
    workflowExecutionId: 'run_worker_1',
  };
  const worker = {
    appendOutputDelta: async (_session, ordinal, delta) => {
      calls.push({ delta, ordinal, type: 'delta' });
    },
    appendProgress: async (_session, ordinal, phase) => {
      calls.push({ ordinal, phase, type: 'progress' });
    },
    claimAndStart: async () => ({ run, session, transition: null }),
    complete: async (_session, content, bytes) => {
      calls.push({ bytes, content, type: 'complete' });
      return { status: 'succeeded' };
    },
    saveCheckpoint: async (_session, ordinal, phase, checkpoint) => {
      calls.push({ checkpoint, ordinal, phase, type: 'checkpoint' });
      return { ...run, checkpoint };
    },
    fail: async (_session, errorCode, errorMessage) => {
      calls.push({ errorCode, errorMessage, type: 'failed' });
      return { status: 'failed' };
    },
    cancel: async () => {
      calls.push({ type: 'cancelled' });
      return { status: 'cancelled' };
    },
  };
  const executor = new ResearchTaskExecutor({
    loadMessages: async () => messages ?? [
      { content: 'research this', id: ids.message, role: 'user' },
    ],
    pipeline: {
      plan: async ({ emit }) => {
        emit('<plan />');
        return { plan: ['query'] };
      },
      execute: async ({ emit }) => {
        emit('<sources />');
        return { sources: ['https://example.com'] };
      },
      synthesize: synthesize ?? (async ({ emit }) => {
        emit('# Report');
      }),
    },
    prepareResources: async () => ({
      aiModel: {}, formattedMessages: [], plannerProviderOptions: {},
      searchKeys: { tavilyKey: 'configured-in-test' },
      synthesisProviderOptions: {},
    }),
    worker,
  });
  return { calls, executor };
}

test('executes real phases in order and durably completes the output', async () => {
  const { calls, executor } = createHarness();
  const receipt = await executor.execute(payload, 'run_worker_1');
  assert.deepEqual(receipt, { runId: ids.run, status: 'succeeded' });
  assert.deepEqual(calls.map((call) => call.type), [
    'delta', 'checkpoint', 'delta', 'checkpoint', 'delta', 'complete',
  ]);
  assert.equal(calls.at(-1).content, '<plan /><sources /># Report');
  assert.equal(calls.at(-1).bytes, 27);
});

test('resumes from a planned checkpoint without repeating planning', async () => {
  const run = createRun();
  run.checkpoint = {
    deltaOrdinal: 1,
    output: '<plan />',
    phase: 'planned',
    plan: { plan: ['query'] },
    version: 1,
  };
  const { calls, executor } = createHarness({ run });
  await executor.execute(payload, 'run_worker_1');
  assert.deepEqual(calls.map((call) => call.type), [
    'delta', 'checkpoint', 'delta', 'complete',
  ]);
  assert.equal(calls.at(-1).content, '<plan /><sources /># Report');
  assert.equal(calls[0].ordinal, 2);
});

test('resumes from a researched checkpoint without repeating prior phases', async () => {
  const run = createRun();
  run.checkpoint = {
    deltaOrdinal: 2,
    execution: { sources: ['https://example.com'] },
    output: '<plan /><sources />',
    phase: 'researched',
    plan: { plan: ['query'] },
    version: 1,
  };
  const { calls, executor } = createHarness({ run });
  await executor.execute(payload, 'run_worker_1');
  assert.deepEqual(calls.map((call) => call.type), ['delta', 'complete']);
  assert.equal(calls[0].ordinal, 3);
});

test('classifies transient pre-synthesis failures as retryable', async () => {
  const { executor } = createHarness();
  executor.dependencies.pipeline.plan = async () => {
    throw new TypeError('network unavailable');
  };
  await assert.rejects(
    executor.execute(payload, 'run_worker_1'),
    (error) => error instanceof ResearchTaskExecutionError && error.retryable,
  );
});

test('never retries synthesis after durable output may have started', async () => {
  const { executor } = createHarness({ synthesize: async ({ emit }) => {
    emit('partial');
    throw new TypeError('network unavailable');
  } });
  await assert.rejects(
    executor.execute(payload, 'run_worker_1'),
    (error) => error instanceof ResearchTaskExecutionError && !error.retryable,
  );
});

test('never reruns providers for an already terminal authoritative run', async () => {
  const { calls, executor } = createHarness({ run: createRun('succeeded') });
  const receipt = await executor.execute(payload, 'run_worker_1');
  assert.equal(receipt.status, 'succeeded');
  assert.deepEqual(calls, []);
});

test('rejects context that does not end at the authoritative request message', async () => {
  const { executor } = createHarness({ messages: [
    { content: 'wrong', id: ids.run, role: 'user' },
  ] });
  await assert.rejects(
    executor.execute(payload, 'run_worker_1'),
    (error) => error instanceof ResearchTaskExecutionError
      && error.cause instanceof ResearchExecutionContractError
      && !error.retryable,
  );
});

test('splits large unicode emissions into bounded durable delta payloads', async () => {
  const { calls, executor } = createHarness({
    synthesize: async ({ emit }) => emit('\u{1F310}'.repeat(10_000)),
  });
  await executor.execute(payload, 'run_worker_1');
  const deltas = calls.filter((call) => call.type === 'delta');
  assert.ok(deltas.length > 3);
  for (const event of deltas) {
    assert.ok(new TextEncoder().encode(event.delta).byteLength <= 16 * 1024);
  }
});
