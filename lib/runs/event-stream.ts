import type { ProductId } from '@/lib/cloud/ids';
import type { RunEventRepository } from './repository.ts';
import {
  formatSseEvent,
  formatSseHeartbeat,
  formatSseRetry,
} from './stream-protocol.ts';
import type {
  GenerationRunRecord,
  GenerationRunStatus,
  RunEventPage,
} from './types.ts';

export const RUN_STREAM_PAGE_SIZE = 100;
export const RUN_STREAM_HEARTBEAT_MS = 15_000;
export const RUN_STREAM_MIN_IDLE_MS = 250;
export const RUN_STREAM_MAX_IDLE_MS = 2_000;
export const RUN_STREAM_RETRY_MS = 1_000;

const TERMINAL_STATUSES: ReadonlySet<GenerationRunStatus> = new Set<GenerationRunStatus>([
  'cancelled',
  'expired',
  'failed',
  'succeeded',
]);

export interface RunEventStreamSource {
  listEvents(afterSequence: number, limit: number): Promise<RunEventPage>;
  readRun(): Promise<GenerationRunRecord>;
}

export interface RunEventStreamOptions {
  afterSequence: number;
  heartbeatMs?: number;
  initialRun: GenerationRunRecord;
  maxIdleMs?: number;
  minIdleMs?: number;
  now?: () => number;
  pageSize?: number;
  retryMs?: number;
  signal: AbortSignal;
  waitForWake?: RunStreamWaitForWake;
}

export type RunStreamWaitForWake = (
  delayMs: number,
  signal: AbortSignal,
) => Promise<void>;

export class RunEventStreamInvariantError extends Error {
  constructor() {
    super('The durable run event stream violated its ordering contract.');
    this.name = 'RunEventStreamInvariantError';
  }
}

/**
 * Produces an SSE frame sequence while keeping PostgreSQL as the authority.
 * The wait boundary can later consume Realtime Broadcast wake hints without
 * changing replay correctness or the route contract.
 */
export async function* iterateRunEventStream(
  source: RunEventStreamSource,
  options: RunEventStreamOptions,
): AsyncGenerator<string, void, void> {
  const pageSize = boundedInteger(
    options.pageSize,
    RUN_STREAM_PAGE_SIZE,
    1,
    500,
  );
  const heartbeatMs = boundedInteger(
    options.heartbeatMs,
    RUN_STREAM_HEARTBEAT_MS,
    1_000,
    60_000,
  );
  const minIdleMs = boundedInteger(
    options.minIdleMs,
    RUN_STREAM_MIN_IDLE_MS,
    10,
    5_000,
  );
  const maxIdleMs = boundedInteger(
    options.maxIdleMs,
    RUN_STREAM_MAX_IDLE_MS,
    minIdleMs,
    10_000,
  );
  const retryMs = boundedInteger(
    options.retryMs,
    RUN_STREAM_RETRY_MS,
    250,
    30_000,
  );
  const now = options.now ?? Date.now;
  const waitForWake = options.waitForWake ?? waitForTimer;

  let cursor = options.afterSequence;
  let idleMs = minIdleMs;
  let lastFrameAt = now();
  let status = options.initialRun.status;

  yield formatSseRetry(retryMs);

  while (!options.signal.aborted) {
    let emittedEvents = false;

    while (!options.signal.aborted) {
      const page = await source.listEvents(cursor, pageSize);
      assertPageContract(page, cursor);

      for (const event of page.items) {
        if (options.signal.aborted) return;
        yield formatSseEvent(event);
        cursor = event.sequence;
        lastFrameAt = now();
        emittedEvents = true;
      }

      if (page.nextSequence === null) break;
      cursor = page.nextSequence;
    }

    if (options.signal.aborted) return;

    if (emittedEvents) {
      // A lifecycle transition and its event commit atomically. Refresh status
      // only after draining events, then perform one final drain before closing.
      status = (await source.readRun()).status;
      idleMs = minIdleMs;
      continue;
    }

    if (TERMINAL_STATUSES.has(status)) return;

    const heartbeatDueIn = Math.max(0, heartbeatMs - (now() - lastFrameAt));
    if (heartbeatDueIn === 0) {
      yield formatSseHeartbeat();
      lastFrameAt = now();
      continue;
    }

    await waitForWake(Math.min(idleMs, heartbeatDueIn), options.signal);
    idleMs = Math.min(maxIdleMs, idleMs * 2);
  }
}

export function createRepositoryRunEventStreamSource(
  repository: RunEventRepository,
  context: Parameters<RunEventRepository['readRun']>[0],
  runId: ProductId,
): RunEventStreamSource {
  return {
    listEvents: (afterSequence, limit) => repository.listEvents(context, {
      afterSequence,
      limit,
      runId,
    }),
    readRun: () => repository.readRun(context, runId),
  };
}

function assertPageContract(page: RunEventPage, cursor: number): void {
  let sequence = cursor;
  for (const event of page.items) {
    if (!Number.isSafeInteger(event.sequence) || event.sequence <= sequence) {
      throw new RunEventStreamInvariantError();
    }
    sequence = event.sequence;
  }
  if (
    page.nextSequence !== null
    && (page.items.length === 0 || page.nextSequence !== sequence)
  ) {
    throw new RunEventStreamInvariantError();
  }
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError('Run event stream timing is outside its safety bounds.');
  }
  return value;
}

async function waitForTimer(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}
