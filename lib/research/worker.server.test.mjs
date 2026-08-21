import assert from 'node:assert/strict';
import test from 'node:test';

import { ResearchRunWorker, ResearchWorkerContractError } from './worker.ts';

const ids = {
  actor: '01900000-0000-7000-8000-000000001001',
  chat: '01900000-0000-7000-8000-000000003001',
  run: '01900000-0000-7000-8000-000000004001',
  workspace: '01900000-0000-7000-8000-000000002001',
};
const workflowExecutionId = 'run_abc123';
const payload = {
  actorId: ids.actor,
  attempt: 1,
  chatId: ids.chat,
  runId: ids.run,
  schemaVersion: 1,
  workspaceId: ids.workspace,
};

function createRun(overrides = {}) {
  return {
    attempt: 1, cancellationRequestedAt: null, chatId: ids.chat, checkpoint: {},
    credentialId: null, credentialSource: 'platform',
    createdAt: '2026-08-09T00:00:00Z', errorCode: null, errorMessage: null,
    id: ids.run, idempotencyKey: 'research-1', initiatedByActorId: ids.actor,
    modelId: null, nextEventSequence: 0, operationType: 'research',
    outputMessageId: null, provider: null, requestHash: 'a'.repeat(64),
    requestMessageId: null, startedAt: null, status: 'queued', terminalAt: null,
    updatedAt: '2026-08-09T00:00:00Z', usage: {}, workflowExecutionId,
    workspaceId: ids.workspace, ...overrides,
  };
}

test('claims the authoritative run and starts it with a minimal event', async () => {
  const calls = [];
  const repository = {
    claimResearchWorkflow: async (scope, request) => {
      calls.push({ request, scope });
      return createRun();
    },
    transitionRun: async (_scope, command) => {
      calls.push(command);
      return { attempt: 1, eventId: command.eventId, eventSequence: 1,
        outputMessageId: null, outputMessageStatus: null, replayed: false,
        runId: ids.run, status: 'running', updatedAt: '2026-08-09T00:00:01Z' };
    },
  };
  const receipt = await new ResearchRunWorker(repository).claimAndStart(payload, workflowExecutionId);
  assert.equal(receipt.transition.status, 'running');
  assert.deepEqual(calls[0], {
    request: { attempt: 1, runId: ids.run, workflowExecutionId },
    scope: { actorId: ids.actor, workspaceId: ids.workspace },
  });
  assert.equal(calls[1].type, 'run.started');
  assert.deepEqual(calls[1].payload, { phase: 'research' });
  assert.match(calls[1].producerEventId, /^start:[0-9a-f]{64}$/);
});

test('does not mutate a terminal run replayed by Trigger', async () => {
  const repository = {
    claimResearchWorkflow: async () => createRun({ status: 'succeeded' }),
    transitionRun: async () => assert.fail('terminal replay must not transition'),
  };
  const receipt = await new ResearchRunWorker(repository).claimAndStart(payload, workflowExecutionId);
  assert.equal(receipt.transition, null);
  assert.equal(receipt.run.status, 'succeeded');
});

test('resumes an already running attempt without a duplicate start event', async () => {
  const repository = {
    claimResearchWorkflow: async () => createRun({ status: 'running' }),
    transitionRun: async () => assert.fail('running replay must not transition'),
  };
  const receipt = await new ResearchRunWorker(repository).claimAndStart(payload, workflowExecutionId);
  assert.equal(receipt.transition, null);
  assert.equal(receipt.run.status, 'running');
});

test('rejects a payload that disagrees with the claimed run', async () => {
  const repository = {
    claimResearchWorkflow: async () => createRun({ chatId: ids.run }),
    transitionRun: async () => assert.fail('mismatched task must not transition'),
  };
  await assert.rejects(
    new ResearchRunWorker(repository).claimAndStart(payload, workflowExecutionId),
    ResearchWorkerContractError,
  );
});
