import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { computeCanonicalSha256 } from '@/lib/cloud/canonical-hash';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import type { ChatMessageRepository } from './repository';
import { chatMessageRepository } from './repository.server';
import type { RunEventRepository } from '@/lib/runs/repository';
import { runEventRepository } from '@/lib/runs/repository.server';
import type {
  GenerationRunRecord,
  TransitionRunRequest,
} from '@/lib/runs/types';
import {
  ChatExecutionAlreadyClaimedError,
  ChatExecutionValidationError,
  parseCloudChatExecutionReference,
} from './execution-contract';

const EXECUTION_CONTEXT_LIMIT = 200;
const PRODUCER = 'paradox.chat';

type ActorContextResolver = () => Promise<ActorContext>;

export interface PreparedChatExecution {
  readonly attempt: number;
  readonly chatId: ProductId;
  readonly context: ActorContext;
  readonly messages: Array<{ content: string; role: string }>;
  readonly outputMessageId: ProductId;
  readonly runId: ProductId;
}

export class ChatRunExecutionService {
  constructor(
    private readonly chats: ChatMessageRepository = chatMessageRepository,
    private readonly runs: RunEventRepository = runEventRepository,
    private readonly resolveContext: ActorContextResolver =
      requireServerActorContext,
  ) {}

  async prepare(
    referenceValue: unknown,
    modelId: string,
    provider: string,
  ): Promise<PreparedChatExecution> {
    const reference = parseCloudChatExecutionReference(referenceValue);
    const context = await this.resolveContext();
    const run = await this.runs.readRun(context, reference.runId);
    this.assertRunMatches(run, context, reference.chatId, modelId, provider);
    const records = await this.chats.listExecutionMessages(
      context,
      reference.runId,
      EXECUTION_CONTEXT_LIMIT,
    );
    if (
      records.length === 0 ||
      records.at(-1)?.id !== run.requestMessageId ||
      records.at(-1)?.role !== 'user'
    ) {
      throw new ChatExecutionValidationError();
    }
    return {
      attempt: Math.max(run.attempt, 1),
      chatId: reference.chatId,
      context,
      messages: records.map((message) => ({
        content: message.content,
        role: message.role,
      })),
      outputMessageId: run.outputMessageId as ProductId,
      runId: reference.runId,
    } satisfies PreparedChatExecution;
  }

  async start(session: PreparedChatExecution): Promise<PreparedChatExecution> {
    const receipt = await this.transition(session, {
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'queued',
      outputContent: null,
      producerEventId: 'execution.started.v1',
      status: 'running',
      type: 'run.started',
    });
    if (receipt.replayed || receipt.status !== 'running') {
      throw new ChatExecutionAlreadyClaimedError();
    }
    return { ...session, attempt: receipt.attempt };
  }

  async complete(
    session: PreparedChatExecution,
    outputContent: string,
    outputBytes: number,
  ) {
    return this.transition(session, {
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'running',
      outputContent,
      producerEventId: 'execution.succeeded.v1',
      status: 'succeeded',
      type: 'run.succeeded',
    }, outputBytes);
  }

  async fail(
    session: PreparedChatExecution,
    outputContent: string,
    outputBytes: number,
  ) {
    return this.transition(session, {
      errorCode: 'CHAT_STREAM_FAILED',
      errorMessage: 'The model response could not be completed.',
      expectedStatus: 'running',
      outputContent,
      producerEventId: 'execution.failed.v1',
      status: 'failed',
      type: 'run.failed',
    }, outputBytes);
  }

  async interrupt(
    session: PreparedChatExecution,
    outputContent: string,
    outputBytes: number,
  ) {
    return this.transition(session, {
      errorCode: null,
      errorMessage: null,
      expectedStatus: 'running',
      outputContent,
      producerEventId: 'execution.cancelled.v1',
      status: 'cancelled',
      type: 'run.cancelled',
    }, outputBytes);
  }

  async failBeforeStart(session: PreparedChatExecution) {
    return this.transition(session, {
      errorCode: 'CHAT_EXECUTION_PREFLIGHT_FAILED',
      errorMessage: 'The model request could not be started.',
      expectedStatus: 'queued',
      outputContent: '',
      producerEventId: 'execution.preflight-failed.v1',
      status: 'failed',
      type: 'run.failed',
    });
  }

  private assertRunMatches(
    run: GenerationRunRecord,
    context: ActorContext,
    chatId: ProductId,
    modelId: string,
    provider: string,
  ): void {
    if (
      run.operationType !== 'chat' ||
      run.chatId !== chatId ||
      run.initiatedByActorId !== context.actorId ||
      run.modelId !== modelId ||
      run.provider !== provider ||
      run.requestMessageId === null ||
      run.outputMessageId === null
    ) {
      throw new ChatExecutionValidationError();
    }
  }

  private async transition(
    session: PreparedChatExecution,
    terminal: Pick<
      TransitionRunRequest,
      | 'errorCode'
      | 'errorMessage'
      | 'expectedStatus'
      | 'outputContent'
      | 'producerEventId'
      | 'status'
      | 'type'
    >,
    outputBytes = 0,
  ) {
    const request: TransitionRunRequest = {
      attempt: session.attempt,
      checkpoint: {
        outputBytes,
        outputMessageId: session.outputMessageId,
      },
      payload: {
        chatId: session.chatId,
        outputMessageId: session.outputMessageId,
      },
      producer: PRODUCER,
      runId: session.runId,
      traceId: null,
      usage: null,
      ...terminal,
    };
    return this.runs.transitionRun(session.context, {
      ...request,
      commandHash: await computeCanonicalSha256(request),
      eventId: createProductId(),
    });
  }
}

export const chatRunExecutionService = new ChatRunExecutionService();
