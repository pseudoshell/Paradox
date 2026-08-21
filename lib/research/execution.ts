import type { ProductId } from '../cloud/ids.ts';
import type { GenerationRunRecord } from '../runs/types.ts';
import type { ResearchTaskPayload } from './task-contract.ts';
import {
  createResearchCheckpoint,
  parseResearchCheckpoint,
} from './checkpoint.ts';
import type {
  ResearchWorkerSession,
  ResearchWorkerStartReceipt,
} from './worker.ts';

const MAX_CONTEXT_MESSAGES = 200;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DELTA_FLUSH_BYTES = 512;
const MAX_DELTA_BYTES = 16 * 1024;



export interface ResearchExecutionMessage {
  content: string;
  id: ProductId;
  role: 'assistant' | 'system' | 'tool' | 'user';
}

export interface PreparedResearchResources {
  aiModel: unknown;
  formattedMessages: unknown[];
  plannerProviderOptions: Record<string, unknown>;
  searchKeys: {
    exaKey?: string | null;
    firecrawlKey?: string | null;
    tavilyKey?: string | null;
  };
  synthesisProviderOptions: Record<string, unknown>;
}

export interface ResearchPipeline {
  execute(options: {
    emit: (content: string) => void;
    plan: unknown;
    searchKeys: PreparedResearchResources['searchKeys'];
    signal?: AbortSignal;
  }): Promise<unknown>;
  plan(options: {
    aiModel: unknown;
    emit: (content: string) => void;
    formattedMessages: unknown[];
    providerOptions: Record<string, unknown>;
    signal?: AbortSignal;
  }): Promise<unknown>;
  synthesize(options: {
    aiModel: unknown;
    emit: (content: string) => void;
    execution: unknown;
    formattedMessages: unknown[];
    plan: unknown;
    providerOptions: Record<string, unknown>;
    signal?: AbortSignal;
  }): Promise<void>;
}

export interface ResearchWorkerPort {
  appendOutputDelta(
    session: ResearchWorkerSession,
    ordinal: number,
    delta: string,
  ): Promise<unknown>;
  appendProgress(
    session: ResearchWorkerSession,
    ordinal: number,
    phase: string,
  ): Promise<unknown>;
  claimAndStart(
    input: unknown,
    workflowExecutionId: string,
  ): Promise<ResearchWorkerStartReceipt>;
  complete(
    session: ResearchWorkerSession,
    outputContent: string,
    outputBytes: number,
  ): Promise<{ status: string }>;
  saveCheckpoint(
    session: ResearchWorkerSession,
    ordinal: number,
    phase: string,
    checkpoint: Record<string, unknown>,
  ): Promise<GenerationRunRecord>;
  fail(
    session: ResearchWorkerSession,
    errorCode: string,
    errorMessage: string,
  ): Promise<{ status: string }>;
  cancel(session: ResearchWorkerSession): Promise<{ status: string }>;
}

export interface ResearchExecutionDependencies {
  loadMessages(
    payload: ResearchTaskPayload,
    limit: number,
  ): Promise<ResearchExecutionMessage[]>;
  pipeline: ResearchPipeline;
  prepareResources(
    run: GenerationRunRecord,
    messages: ResearchExecutionMessage[],
  ): Promise<PreparedResearchResources>;
  worker: ResearchWorkerPort;
}

export interface ResearchExecutionReceipt {
  runId: ProductId;
  status: string;
}

export class ResearchTaskExecutor {
  private readonly dependencies: ResearchExecutionDependencies;

  constructor(dependencies: ResearchExecutionDependencies) {
    this.dependencies = dependencies;
  }

  async execute(
    payload: ResearchTaskPayload,
    workflowExecutionId: string,
    signal?: AbortSignal,
  ): Promise<ResearchExecutionReceipt> {
    const started = await this.dependencies.worker.claimAndStart(
      payload,
      workflowExecutionId,
    );
    if (isTerminal(started.run.status)) {
      return { runId: payload.runId, status: started.run.status };
    }
    if (started.run.status !== 'running') {
      throw new ResearchExecutionContractError();
    }

    const checkpoint = parseResearchCheckpoint(started.run.checkpoint);
    const output = new ResearchOutputBuffer(
      this.dependencies.worker,
      started.session,
      checkpoint?.output ?? '',
      checkpoint?.deltaOrdinal ?? 0,
    );
    let phase: ResearchExecutionPhase = 'preflight';
    try {
      const messages = await this.dependencies.loadMessages(
        payload,
        MAX_CONTEXT_MESSAGES,
      );
      assertMessagesMatchRun(messages, started.run);
      const resources = await this.dependencies.prepareResources(
        started.run,
        messages,
      );

      phase = 'planning';
      const plan = checkpoint?.plan ?? await this.dependencies.pipeline.plan({
        aiModel: resources.aiModel,
        emit: output.emit,
        formattedMessages: resources.formattedMessages,
        providerOptions: resources.plannerProviderOptions,
        signal,
      });
      if (!checkpoint) {
        await output.flush();
        const snapshot = output.snapshot();
        await this.dependencies.worker.saveCheckpoint(
          started.session,
          1,
          'planning_complete',
          createResearchCheckpoint({
            deltaOrdinal: snapshot.deltaOrdinal,
            output: snapshot.content,
            phase: 'planned',
            plan,
          }),
        );
      }

      phase = 'research';
      const execution = checkpoint?.phase === 'researched'
        ? checkpoint.execution
        : await this.dependencies.pipeline.execute({
            emit: output.emit,
            plan,
            searchKeys: resources.searchKeys,
            signal,
          });
      if (checkpoint?.phase !== 'researched') {
        await output.flush();
        const snapshot = output.snapshot();
        await this.dependencies.worker.saveCheckpoint(
          started.session,
          2,
          'research_complete',
          createResearchCheckpoint({
            deltaOrdinal: snapshot.deltaOrdinal,
            execution,
            output: snapshot.content,
            phase: 'researched',
            plan,
          }),
        );
      }

      phase = 'synthesis';
      output.enableAutoFlush();
      await this.dependencies.pipeline.synthesize({
        aiModel: resources.aiModel,
        emit: output.emit,
        execution,
        formattedMessages: resources.formattedMessages,
        plan,
        providerOptions: resources.synthesisProviderOptions,
        signal,
      });
      const completedOutput = await output.finish();
      const receipt = await this.dependencies.worker.complete(
        started.session,
        completedOutput.content,
        completedOutput.bytes,
      );
      return { runId: payload.runId, status: receipt.status };


    } catch (error) {
      if (phase === 'synthesis') await output.flush().catch(() => undefined);
      throw new ResearchTaskExecutionError(phase, error);
    }
  }

  async finalizeFailure(
    payload: ResearchTaskPayload,
    workflowExecutionId: string,
    error: unknown,
  ): Promise<void> {
    const started = await this.dependencies.worker.claimAndStart(
      payload,
      workflowExecutionId,
    );
    if (isTerminal(started.run.status)) return;
    const phase = error instanceof ResearchTaskExecutionError
      ? error.phase
      : 'preflight';
    await this.dependencies.worker.fail(
      started.session,
      `RESEARCH_${phase.toUpperCase()}_FAILED`,
      'The research job could not be completed.',
    );
  }

  async finalizeCancellation(
    payload: ResearchTaskPayload,
    workflowExecutionId: string,
  ): Promise<void> {
    const started = await this.dependencies.worker.claimAndStart(
      payload,
      workflowExecutionId,
    );
    if (isTerminal(started.run.status)) return;
    await this.dependencies.worker.cancel(started.session);
  }
}

export type ResearchExecutionPhase =
  | 'planning'
  | 'preflight'
  | 'research'
  | 'synthesis';

export class ResearchTaskExecutionError extends Error {
  readonly cause: unknown;
  readonly phase: ResearchExecutionPhase;
  readonly retryable: boolean;

  constructor(phase: ResearchExecutionPhase, cause: unknown) {
    super('A durable research phase failed.');
    this.name = 'ResearchTaskExecutionError';
    this.cause = cause;
    this.phase = phase;
    this.retryable = phase !== 'synthesis' && isRetryableCause(cause);
  }
}

export function isResearchCancellationError(error: unknown): boolean {
  const pending = [error];
  const visited = new Set<unknown>();
  while (pending.length > 0 && visited.size < 20) {
    const current = pending.shift();
    if (current == null || visited.has(current)) continue;
    visited.add(current);
    if (
      current instanceof Error
      && (current.name === 'AbortError' || /abort|cancel/i.test(current.message))
    ) {
      return true;
    }
    if (typeof current === 'object' && 'cause' in current) {
      pending.push((current as { cause?: unknown }).cause);
    }
  }
  return false;
}

export class ResearchExecutionContractError extends Error {
  readonly code = 'RESEARCH_EXECUTION_CONTRACT_MISMATCH';
  readonly retryable = false;

  constructor() {
    super('The authoritative research execution state is invalid.');
    this.name = 'ResearchExecutionContractError';
  }
}

class ResearchOutputBuffer {
  private autoFlush = true;
  private buffer = '';

  private bufferBytes = 0;
  private content: string;
  private contentBytes: number;
  private ordinal: number;
  private readonly session: ResearchWorkerSession;
  private readonly worker: ResearchWorkerPort;
  private writes = Promise.resolve();
  readonly emit = (value: string): void => {
    if (typeof value !== 'string' || value.length === 0) return;
    const bytes = new TextEncoder().encode(value).byteLength;
    if (this.contentBytes + bytes > MAX_OUTPUT_BYTES) {
      throw new ResearchOutputLimitError();
    }
    this.content += value;
    this.contentBytes += bytes;
    this.buffer += value;
    this.bufferBytes += bytes;
    if (this.autoFlush && this.bufferBytes >= DELTA_FLUSH_BYTES) {
      this.scheduleFlush();
    }
  };

  constructor(
    worker: ResearchWorkerPort,
    session: ResearchWorkerSession,
    initialContent: string,
    initialOrdinal: number,
  ) {
    this.worker = worker;
    this.session = session;
    this.content = initialContent;
    this.contentBytes = new TextEncoder().encode(initialContent).byteLength;
    this.ordinal = initialOrdinal;
  }

  enableAutoFlush(): void {
    this.autoFlush = true;
  }

  async flush(): Promise<void> {
    this.scheduleFlush();
    await this.writes;
  }

  async finish(): Promise<{ bytes: number; content: string }> {
    await this.flush();
    return { bytes: this.contentBytes, content: this.content };
  }

  snapshot(): { bytes: number; content: string; deltaOrdinal: number } {
    return {
      bytes: this.contentBytes,
      content: this.content,
      deltaOrdinal: this.ordinal,
    };
  }

  private scheduleFlush(): void {
    if (this.buffer.length === 0) return;
    const buffered = this.buffer;
    this.buffer = '';
    this.bufferBytes = 0;
    for (const delta of splitUtf8(buffered, MAX_DELTA_BYTES)) {
      const ordinal = ++this.ordinal;
      this.writes = this.writes.then(async () => {
        await this.worker.appendOutputDelta(this.session, ordinal, delta);
      });
    }
  }
}

function splitUtf8(value: string, maximumBytes: number): string[] {
  if (new TextEncoder().encode(value).byteLength <= maximumBytes) return [value];
  const chunks: string[] = [];
  let chunk = '';
  let chunkBytes = 0;
  for (const character of value) {
    const bytes = new TextEncoder().encode(character).byteLength;
    if (chunkBytes + bytes > maximumBytes && chunk.length > 0) {
      chunks.push(chunk);
      chunk = '';
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += bytes;
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks;
}

export class ResearchOutputLimitError extends Error {
  readonly code = 'RESEARCH_OUTPUT_LIMIT_EXCEEDED';
  readonly retryable = false;

  constructor() {
    super('The research output exceeded its durable size limit.');
    this.name = 'ResearchOutputLimitError';
  }
}

function assertMessagesMatchRun(
  messages: ResearchExecutionMessage[],
  run: GenerationRunRecord,
): void {
  const last = messages.at(-1);
  if (
    messages.length === 0
    || !last
    || last.id !== run.requestMessageId
    || last.role !== 'user'
  ) {
    throw new ResearchExecutionContractError();
  }
}

function isTerminal(status: string): boolean {
  return ['cancelled', 'expired', 'failed', 'succeeded'].includes(status);
}

function isRetryableCause(error: unknown): boolean {
  const pending = [error];
  const visited = new Set<unknown>();
  while (pending.length > 0 && visited.size < 20) {
    const current = pending.shift();
    if (current == null || visited.has(current)) continue;
    visited.add(current);
    if (current instanceof TypeError) return true;
    if (typeof current !== 'object') continue;
    const candidate = current as {
      cause?: unknown;
      retryable?: unknown;
      status?: unknown;
      statusCode?: unknown;
    };
    if (candidate.retryable === true) return true;
    const status = typeof candidate.status === 'number'
      ? candidate.status
      : candidate.statusCode;
    if (typeof status === 'number' && (status === 408 || status === 429 || status >= 500)) {
      return true;
    }
    if (candidate.cause !== undefined) pending.push(candidate.cause);
  }
  return false;
}
