import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type { GenerationRunRecord } from '@/lib/runs/types';

export const RESEARCH_TASK_ID = 'paradox-research-v1';
export const RESEARCH_TASK_SCHEMA_VERSION = 1 as const;
export const RESEARCH_TASK_IDEMPOTENCY_TTL = '14d';

const productIdSchema = z.string().uuid();
const researchTaskPayloadSchema = z.object({
  actorId: productIdSchema,
  attempt: z.number().int().min(1).max(100),
  chatId: productIdSchema,
  runId: productIdSchema,
  schemaVersion: z.literal(RESEARCH_TASK_SCHEMA_VERSION),
  workspaceId: productIdSchema,
}).strict();

export interface ResearchTaskPayload {
  actorId: ProductId;
  attempt: number;
  chatId: ProductId;
  runId: ProductId;
  schemaVersion: typeof RESEARCH_TASK_SCHEMA_VERSION;
  workspaceId: ProductId;
}

export interface ResearchTriggerRequest {
  options: {
    concurrencyKey: string;
    idempotencyKey: string[];
    idempotencyKeyTTL: typeof RESEARCH_TASK_IDEMPOTENCY_TTL;
  };
  payload: ResearchTaskPayload;
  taskId: typeof RESEARCH_TASK_ID;
}

export interface ResearchDispatchReceipt {
  workflowExecutionId: string;
}

export class ResearchTaskContractError extends Error {
  readonly code = 'INVALID_RESEARCH_TASK_CONTRACT';
  readonly retryable = false;

  constructor() {
    super('The durable research task contract is invalid.');
    this.name = 'ResearchTaskContractError';
  }
}

export function parseResearchTaskPayload(value: unknown): ResearchTaskPayload {
  try {
    return researchTaskPayloadSchema.parse(value) as ResearchTaskPayload;
  } catch {
    throw new ResearchTaskContractError();
  }
}

export function createResearchTaskPayload(
  run: GenerationRunRecord,
): ResearchTaskPayload {
  if (
    run.operationType !== 'research'
    || run.status !== 'queued'
    || run.attempt < 0
  ) {
    throw new ResearchTaskContractError();
  }

  return parseResearchTaskPayload({
    actorId: run.initiatedByActorId,
    attempt: Math.max(run.attempt, 1),
    chatId: run.chatId,
    runId: run.id,
    schemaVersion: RESEARCH_TASK_SCHEMA_VERSION,
    workspaceId: run.workspaceId,
  });
}

export function createResearchTriggerRequest(
  value: unknown,
): ResearchTriggerRequest {
  const payload = parseResearchTaskPayload(value);
  return {
    options: {
      concurrencyKey: payload.workspaceId,
      idempotencyKey: [
        RESEARCH_TASK_ID,
        payload.runId,
        `attempt-${payload.attempt}`,
      ],
      idempotencyKeyTTL: RESEARCH_TASK_IDEMPOTENCY_TTL,
    },
    payload,
    taskId: RESEARCH_TASK_ID,
  };
}

export function parseResearchDispatchReceipt(
  value: unknown,
): ResearchDispatchReceipt {
  const id = value && typeof value === 'object' && 'id' in value
    ? (value as { id: unknown }).id
    : null;
  if (
    typeof id !== 'string'
    || !/^run_[A-Za-z0-9_-]{1,200}$/.test(id)
  ) {
    throw new ResearchTaskContractError();
  }
  return { workflowExecutionId: id };
}
