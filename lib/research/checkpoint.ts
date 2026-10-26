import { z } from 'zod';
import type { RunEventPayload } from '../runs/types.ts';

const MAX_CHECKPOINT_BYTES = 1024 * 1024;
const MAX_CHECKPOINT_OUTPUT_BYTES = 512 * 1024;

const baseSchema = z.object({
  deltaOrdinal: z.number().int().min(0),
  output: z.string(),
  plan: z.record(z.string(), z.unknown()),
  version: z.literal(1),
});
const checkpointSchema = z.discriminatedUnion('phase', [
  baseSchema.extend({ phase: z.literal('planned') }).strict(),
  baseSchema.extend({
    execution: z.record(z.string(), z.unknown()),
    phase: z.literal('researched'),
  }).strict(),
]);

export type ResearchCheckpoint = Readonly<Record<string, unknown>> & {
  deltaOrdinal: number;
  execution?: Record<string, unknown>;
  output: string;
  phase: 'planned' | 'researched';
  plan: Record<string, unknown>;
  version: 1;
};

export function parseResearchCheckpoint(
  value: RunEventPayload,
): ResearchCheckpoint | null {
  if (Object.keys(value).length === 0) return null;
  try {
    const parsed = checkpointSchema.parse(value);
    const execution = parsed.phase === 'researched' ? parsed.execution : undefined;
    const checkpoint = {
      deltaOrdinal: parsed.deltaOrdinal,
      ...(execution ? { execution } : {}),
      output: parsed.output,
      phase: parsed.phase,
      plan: parsed.plan,
      version: 1 as const,
    };
    assertCheckpointSize(checkpoint);
    return checkpoint;
  } catch {
    throw new ResearchCheckpointError();
  }
}

export function createResearchCheckpoint(input: {
  deltaOrdinal: number;
  execution?: unknown;
  output: string;
  phase: 'planned' | 'researched';
  plan: unknown;
}): ResearchCheckpoint {
  try {
    const plan = z.record(z.string(), z.unknown()).parse(input.plan);
    const execution = input.phase === 'researched'
      ? z.record(z.string(), z.unknown()).parse(input.execution)
      : undefined;
    const checkpoint = {
      deltaOrdinal: z.number().int().min(0).parse(input.deltaOrdinal),
      ...(execution ? { execution } : {}),
      output: input.output,
      phase: input.phase,
      plan,
      version: 1 as const,
    };
    assertCheckpointSize(checkpoint);
    return checkpoint;
  } catch (error) {
    if (error instanceof ResearchCheckpointError) throw error;
    throw new ResearchCheckpointError();
  }
}

export class ResearchCheckpointError extends Error {
  readonly code = 'RESEARCH_CHECKPOINT_INVALID';
  readonly retryable = false;

  constructor() {
    super('The durable research checkpoint is invalid.');
    this.name = 'ResearchCheckpointError';
  }
}

function assertCheckpointSize(checkpoint: ResearchCheckpoint): void {
  const encoder = new TextEncoder();
  if (
    encoder.encode(checkpoint.output).byteLength > MAX_CHECKPOINT_OUTPUT_BYTES
    || encoder.encode(JSON.stringify(checkpoint)).byteLength > MAX_CHECKPOINT_BYTES
  ) {
    throw new ResearchCheckpointError();
  }
}
