import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  AppendRunEventRequest,
  GenerationRunStatus,
  ListRunEventsQuery,
  RunEventPayload,
  TransitionRunRequest,
} from './types';

export const MAX_EVENT_PAYLOAD_BYTES = 32 * 1024;
export const MAX_CHECKPOINT_BYTES = 1024 * 1024;
export const MAX_USAGE_BYTES = 64 * 1024;
export const MAX_OUTPUT_CONTENT_BYTES = 4 * 1024 * 1024;
const productIdSchema = z.string().uuid();
const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/);
const eventTypeSchema = identifierSchema.min(3);
const runStatusSchema = z.enum([
  'queued',
  'running',
  'waiting',
  'succeeded',
  'failed',
  'cancelled',
  'expired',
]);
const targetRunStatusSchema = z.enum([
  'running',
  'waiting',
  'succeeded',
  'failed',
  'cancelled',
  'expired',
]);
const payloadSchema = z.record(z.string(), z.unknown());

export class RunValidationError extends Error {
  readonly code = 'INVALID_RUN_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The run request is invalid.');
    this.name = 'RunValidationError';
  }
}

export function parseRunId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new RunValidationError();
  }
}

export function parseListRunEventsQuery(value: unknown): ListRunEventsQuery {
  try {
    const parsed = z.object({
      afterSequence: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(500).default(100),
      runId: productIdSchema,
    }).strict().parse(value);
    return { ...parsed, runId: parsed.runId as ProductId };
  } catch {
    throw new RunValidationError();
  }
}

export function parseAppendRunEventRequest(
  value: unknown,
): AppendRunEventRequest {
  try {
    const parsed = eventInputSchema.parse(value);
    return {
      ...parsed,
      payload: normalizeObject(parsed.payload, MAX_EVENT_PAYLOAD_BYTES),
      runId: parsed.runId as ProductId,
      traceId: parsed.traceId as ProductId | null,
    };
  } catch (error) {
    if (error instanceof RunValidationError) throw error;
    throw new RunValidationError();
  }
}

export function parseTransitionRunRequest(
  value: unknown,
): TransitionRunRequest {
  try {
    const parsed = eventInputSchema.extend({
      checkpoint: payloadSchema.nullable().default(null),
      errorCode: z.string().trim().min(1).max(120).nullable().default(null),
      errorMessage: z.string().trim().min(1).max(2000).nullable().default(null),
      expectedStatus: runStatusSchema,
      outputContent: z.string().nullable().default(null),
      status: targetRunStatusSchema,
      usage: payloadSchema.nullable().default(null),
    }).strict().parse(value);
    if (!isAllowedTransition(parsed.expectedStatus, parsed.status)) {
      throw new RunValidationError();
    }
    if (
      (parsed.status === 'failed' || parsed.status === 'expired')
        ? parsed.errorCode === null
        : parsed.status === 'succeeded' &&
          (parsed.errorCode !== null || parsed.errorMessage !== null)
    ) {
      throw new RunValidationError();
    }
    if (parsed.outputContent !== null) {
      assertByteLength(parsed.outputContent, MAX_OUTPUT_CONTENT_BYTES);
    }
    return {
      ...parsed,
      checkpoint:
        parsed.checkpoint === null
          ? null
          : normalizeObject(parsed.checkpoint, MAX_CHECKPOINT_BYTES),
      payload: normalizeObject(parsed.payload, MAX_EVENT_PAYLOAD_BYTES),
      runId: parsed.runId as ProductId,
      traceId: parsed.traceId as ProductId | null,
      usage:
        parsed.usage === null
          ? null
          : normalizeObject(parsed.usage, MAX_USAGE_BYTES),
    };
  } catch (error) {
    if (error instanceof RunValidationError) throw error;
    throw new RunValidationError();
  }
}

const eventInputSchema = z.object({
  attempt: z.number().int().min(1).max(100),
  payload: payloadSchema.default({}),
  producer: identifierSchema,
  producerEventId: z.string().trim().min(1).max(200),
  runId: productIdSchema,
  traceId: productIdSchema.nullable().default(null),
  type: eventTypeSchema,
}).strict();

function isAllowedTransition(
  current: GenerationRunStatus,
  target: Exclude<GenerationRunStatus, 'queued'>,
): boolean {
  switch (current) {
    case 'queued':
      return ['running', 'failed', 'cancelled', 'expired'].includes(target);
    case 'running':
      return ['waiting', 'succeeded', 'failed', 'cancelled'].includes(target);
    case 'waiting':
      return ['running', 'succeeded', 'failed', 'cancelled', 'expired'].includes(target);
    default:
      return false;
  }
}

function normalizeObject(
  value: Record<string, unknown>,
  maximumBytes: number,
): RunEventPayload {
  try {
    const serialized = JSON.stringify(value);
    assertByteLength(serialized, maximumBytes);
    return JSON.parse(serialized) as RunEventPayload;
  } catch {
    throw new RunValidationError();
  }
}

function assertByteLength(value: string, maximum: number): void {
  if (new TextEncoder().encode(value).byteLength > maximum) {
    throw new RunValidationError();
  }
}
