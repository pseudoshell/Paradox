import { computeCanonicalSha256 } from '../cloud/canonical-hash.ts';
import { createProductId } from '../cloud/ids.ts';
import type { RunActorScope, RunEventRepository } from '../runs/repository.ts';
import type {
  GenerationRunRecord,
  RunEventRecord,
  RunTransitionReceipt,
} from '../runs/types.ts';
import {
  parseResearchTaskPayload,
  type ResearchTaskPayload,
} from './task-contract.ts';

const PRODUCER = 'paradox.research.worker';
const terminalStatuses = new Set(['cancelled', 'expired', 'failed', 'succeeded']);

export interface ResearchWorkerStartReceipt {
  run: GenerationRunRecord;
  session: ResearchWorkerSession;
  transition: RunTransitionReceipt | null;
}

export interface ResearchWorkerSession {
  payload: ResearchTaskPayload;
  run: GenerationRunRecord;
  scope: RunActorScope;
  workflowExecutionId: string;
}

export class ResearchWorkerContractError extends Error {
  readonly code = 'RESEARCH_WORKER_CONTRACT_MISMATCH';
  readonly retryable = false;

  constructor() {
    super('The research task does not match its authoritative run.');
    this.name = 'ResearchWorkerContractError';
  }
}

export class ResearchRunWorker {
  private readonly repository: RunEventRepository;

  constructor(repository: RunEventRepository) {
    this.repository = repository;
  }

  async claimAndStart(
    input: unknown,
    workflowExecutionId: string,
  ): Promise<ResearchWorkerStartReceipt> {
    const payload = parseResearchTaskPayload(input);
    const scope = createScope(payload);
    const run = await this.repository.claimResearchWorkflow(scope, {
      attempt: payload.attempt,
      runId: payload.runId,
      workflowExecutionId,
    });

    assertTaskMatchesRun(payload, workflowExecutionId, run);
    if (terminalStatuses.has(run.status) || run.status === 'waiting') {
      return {
        run,
        session: { payload, run, scope, workflowExecutionId },
        transition: null,
      };
    }
    if (run.status === 'running') {
      return {
        run,
        session: { payload, run, scope, workflowExecutionId },
        transition: null,
      };
    }
    if (run.status !== 'queued') {
      throw new ResearchWorkerContractError();
    }

    const producerEventId = `start:${await computeCanonicalSha256(workflowExecutionId)}`;
    const request = {
      attempt: payload.attempt,
      checkpoint: null,
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'queued' as const,
      outputContent: null,
      payload: { phase: 'research' },
      producer: PRODUCER,
      producerEventId,
      runId: payload.runId,
      status: 'running' as const,
      traceId: null,
      type: 'run.started',
      usage: null,
    };
    const transition = await this.repository.transitionRun(scope, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
    const startedRun = { ...run, status: transition.status };
    return {
      run: startedRun,
      session: { payload, run: startedRun, scope, workflowExecutionId },
      transition,
    };
  }

  async appendOutputDelta(
    session: ResearchWorkerSession,
    ordinal: number,
    delta: string,
  ): Promise<RunEventRecord> {
    if (!Number.isSafeInteger(ordinal) || ordinal < 1 || delta.length === 0) {
      throw new ResearchWorkerContractError();
    }
    return this.repository.appendEvent(session.scope, {
      attempt: session.payload.attempt,
      eventId: createProductId(),
      payload: { delta },
      producer: PRODUCER,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        `delta:${ordinal}`,
      ),
      runId: session.payload.runId,
      traceId: null,
      type: 'message.delta',
    });
  }

  async appendProgress(
    session: ResearchWorkerSession,
    ordinal: number,
    phase: string,
  ): Promise<RunEventRecord> {
    if (!Number.isSafeInteger(ordinal) || ordinal < 1 || !/^[a-z_]{3,40}$/.test(phase)) {
      throw new ResearchWorkerContractError();
    }
    return this.repository.appendEvent(session.scope, {
      attempt: session.payload.attempt,
      eventId: createProductId(),
      payload: { phase },
      producer: PRODUCER,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        `progress:${ordinal}:${phase}`,
      ),
      runId: session.payload.runId,
      traceId: null,
      type: 'run.progress',
    });
  }

  async saveCheckpoint(
    session: ResearchWorkerSession,
    ordinal: number,
    phase: string,
    checkpoint: Record<string, unknown>,
  ): Promise<GenerationRunRecord> {
    if (!Number.isSafeInteger(ordinal) || ordinal < 1 || !/^[a-z_]{3,40}$/.test(phase)) {
      throw new ResearchWorkerContractError();
    }
    const payload = { phase };
    const request = {
      attempt: session.payload.attempt,
      checkpoint,
      payload,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        `checkpoint:${ordinal}:${phase}`,
      ),
      runId: session.payload.runId,
    };
    return this.repository.checkpointResearchRun(session.scope, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }

  async fail(
    session: ResearchWorkerSession,
    errorCode: string,
    errorMessage: string,
  ): Promise<RunTransitionReceipt> {
    const request = {
      attempt: session.payload.attempt,
      checkpoint: null,
      errorCode,
      errorMessage,
      expectedStatus: 'running' as const,
      outputContent: null,
      payload: { errorCode },
      producer: PRODUCER,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        `failed:${errorCode}`,
      ),
      runId: session.payload.runId,
      status: 'failed' as const,
      traceId: null,
      type: 'run.failed',
      usage: null,
    };
    return this.repository.transitionRun(session.scope, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }

  async cancel(
    session: ResearchWorkerSession,
  ): Promise<RunTransitionReceipt> {
    const request = {
      attempt: session.payload.attempt,
      checkpoint: null,
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'running' as const,
      outputContent: null,
      payload: { reason: 'cancelled' },
      producer: PRODUCER,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        'cancelled',
      ),
      runId: session.payload.runId,
      status: 'cancelled' as const,
      traceId: null,
      type: 'run.cancelled',
      usage: null,
    };
    return this.repository.transitionRun(session.scope, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }

  async complete(
    session: ResearchWorkerSession,
    outputContent: string,
    outputBytes: number,
  ): Promise<RunTransitionReceipt> {
    const request = {
      attempt: session.payload.attempt,
      checkpoint: { outputBytes, phase: 'complete' },
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'running' as const,
      outputContent,
      payload: { outputBytes },
      producer: PRODUCER,
      producerEventId: await createProducerEventId(
        session.workflowExecutionId,
        'complete',
      ),
      runId: session.payload.runId,
      status: 'succeeded' as const,
      traceId: null,
      type: 'run.succeeded',
      usage: null,
    };
    return this.repository.transitionRun(session.scope, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }
}

function createScope(payload: ResearchTaskPayload): RunActorScope {
  return { actorId: payload.actorId, workspaceId: payload.workspaceId };
}

function assertTaskMatchesRun(
  payload: ResearchTaskPayload,
  workflowExecutionId: string,
  run: GenerationRunRecord,
): void {
  if (
    run.id !== payload.runId
    || run.workspaceId !== payload.workspaceId
    || run.chatId !== payload.chatId
    || run.initiatedByActorId !== payload.actorId
    || run.attempt !== payload.attempt
    || run.operationType !== 'research'
    || run.workflowExecutionId !== workflowExecutionId
  ) {
    throw new ResearchWorkerContractError();
  }
}

async function createProducerEventId(
  workflowExecutionId: string,
  operation: string,
): Promise<string> {
  return `research:${await computeCanonicalSha256(
    `${workflowExecutionId}:${operation}`,
  )}`;
}
