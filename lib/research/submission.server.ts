import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import type { ChatMessageRepository } from '@/lib/chats/repository';
import type { ChatSubmissionReceipt } from '@/lib/chats/types';
import {
  ChatValidationError,
  parseChatId,
  parseReserveChatTurnRequest,
} from '@/lib/chats/validation';
import { computeResearchSubmissionRequestHash } from '@/lib/chats/submission-hash';
import { createProductId } from '@/lib/cloud/ids';
import { providerCredentialResolver } from '@/lib/credentials/provider-resolution.server';
import type { ProviderCredentialSelection } from '@/lib/credentials/provider-selection';
import { findModelConfig } from '@/lib/models';
import { runEventRepository } from '@/lib/runs/repository.server';
import type { RunEventRepository } from '@/lib/runs/repository';
import { researchWorkflowDispatcher } from './dispatch.server';
import { createResearchTaskPayload } from './task-contract';

interface ResearchDispatcher {
  dispatch(payload: ReturnType<typeof createResearchTaskPayload>): Promise<{
    workflowExecutionId: string;
  }>;
}

type ContextResolver = () => Promise<ActorContext>;

export class ResearchSubmissionService {
  constructor(
    private readonly chats: ChatMessageRepository = chatMessageRepository,
    private readonly runs: RunEventRepository = runEventRepository,
    private readonly dispatcher: ResearchDispatcher = researchWorkflowDispatcher,
    private readonly resolveContext: ContextResolver = requireServerActorContext,
  ) {}

  async reserveAndDispatch(
    chatId: unknown,
    input: unknown,
    selection: ProviderCredentialSelection,
  ): Promise<ChatSubmissionReceipt> {
    const parsedChatId = parseChatId(chatId);
    const request = parseReserveChatTurnRequest(input);
    const model = findModelConfig(request.modelId);
    if (!model) throw new ChatValidationError();

    const context = await this.resolveContext();
    await providerCredentialResolver.resolveModelProvider(
      context,
      model.provider,
      selection,
    );
    const submission = {
      ...request,
      chatId: parsedChatId,
      credentialId: selection.source === 'byok' ? selection.credentialId : null,
      credentialSource: selection.source,
      provider: model.provider,
    };
    const receipt = await this.chats.submitResearch(context, {
      ...submission,
      initialEventId: createProductId(),
      outputMessageId: createProductId(),
      requestHash: await computeResearchSubmissionRequestHash(submission),
      requestMessageId: createProductId(),
      runId: createProductId(),
    });

    const run = await this.runs.readRun(context, receipt.runId);
    if (run.workflowExecutionId || run.status !== 'queued') return receipt;

    const taskPayload = createResearchTaskPayload(run);
    const dispatched = await this.dispatcher.dispatch(taskPayload);
    await this.runs.claimResearchWorkflow(context, {
      attempt: taskPayload.attempt,
      runId: run.id,
      workflowExecutionId: dispatched.workflowExecutionId,
    });
    return receipt;
  }
}

export const researchSubmissionService = new ResearchSubmissionService();
