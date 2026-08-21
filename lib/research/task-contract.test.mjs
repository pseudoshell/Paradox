import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createResearchTaskPayload,
  createResearchTriggerRequest,
  parseResearchDispatchReceipt,
  parseResearchTaskPayload,
  RESEARCH_TASK_ID,
  ResearchTaskContractError,
} from './task-contract.ts';

const payload = {
  actorId: '01900000-0000-7000-8000-000000001001',
  attempt: 1,
  chatId: '01900000-0000-7000-8000-000000003001',
  runId: '01900000-0000-7000-8000-000000005001',
  schemaVersion: 1,
  workspaceId: '01900000-0000-7000-8000-000000002001',
};

test('accepts only the minimal server-owned durable payload', () => {
  assert.deepEqual(parseResearchTaskPayload(payload), payload);
  assert.throws(
    () => parseResearchTaskPayload({ ...payload, query: 'secret mutable input' }),
    ResearchTaskContractError,
  );
  assert.throws(
    () => parseResearchTaskPayload({ ...payload, attempt: 0 }),
    ResearchTaskContractError,
  );
});

test('derives a tenant queue and retry-stable dispatch identity', () => {
  const request = createResearchTriggerRequest(payload);
  assert.equal(request.taskId, RESEARCH_TASK_ID);
  assert.equal(request.options.concurrencyKey, payload.workspaceId);
  assert.deepEqual(request.options.idempotencyKey, [
    RESEARCH_TASK_ID,
    payload.runId,
    'attempt-1',
  ]);
  assert.equal(request.options.idempotencyKeyTTL, '14d');
});

test('creates payloads only for queued authoritative research runs', () => {
  const baseRun = {
    attempt: 1,
    chatId: payload.chatId,
    id: payload.runId,
    initiatedByActorId: payload.actorId,
    operationType: 'research',
    status: 'queued',
    workspaceId: payload.workspaceId,
  };
  assert.deepEqual(createResearchTaskPayload(baseRun), payload);
  assert.deepEqual(
    createResearchTaskPayload({ ...baseRun, attempt: 0 }),
    payload,
  );
  assert.throws(
    () => createResearchTaskPayload({ ...baseRun, operationType: 'chat' }),
    ResearchTaskContractError,
  );
  assert.throws(
    () => createResearchTaskPayload({ ...baseRun, status: 'running' }),
    ResearchTaskContractError,
  );
});

test('exposes only a validated Trigger.dev run identifier', () => {
  assert.deepEqual(parseResearchDispatchReceipt({ id: 'run_abc-123' }), {
    workflowExecutionId: 'run_abc-123',
  });
  assert.throws(
    () => parseResearchDispatchReceipt({ id: 'task_abc' }),
    ResearchTaskContractError,
  );
});
