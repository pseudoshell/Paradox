import 'server-only';

import { MODELS_REGISTRY } from '@/lib/models';
import type { GenerationRunRecord } from '@/lib/runs/types';
import { getPlatformCredentialStore } from '@/lib/credentials/platform-credentials.server';
import { providerCredentialResolver } from '@/lib/credentials/provider-resolution.server';
import type { ModelCredentialProvider } from '@/lib/credentials/provider-selection';
import { createProviderModel } from '@/app/api/chat/_lib/providers';
import {
  buildPlannerProviderOptions,
  buildSynthesisProviderOptions,
} from '@/app/api/chat/research/_lib/providers';
import { executeResearchPlan } from '@/app/api/chat/research/_lib/executor';
import { planResearch } from '@/app/api/chat/research/_lib/planner';
import { synthesizeResearch } from '@/app/api/chat/research/_lib/synthesis';
import type {
  ResearchExecutionResult,
  ResearchPlanResult,
} from '@/app/api/chat/research/_lib/types';
import type { ProviderKeys } from '@/app/api/chat/_lib/types';
import { researchContextRepository } from './context-repository.server';
import {
  ResearchExecutionContractError,
  ResearchTaskExecutor,
  type PreparedResearchResources,
  type ResearchExecutionMessage,
  type ResearchPipeline,
} from './execution';
import { researchRunWorker } from './worker.server';

const pipeline: ResearchPipeline = {
  execute: ({ emit, plan, searchKeys, signal }) => executeResearchPlan({
    emit,
    planResult: plan as ResearchPlanResult,
    searchKeys,
    signal,
  }),
  plan: ({ aiModel, emit, formattedMessages, providerOptions, signal }) =>
    planResearch({
      aiModel,
      emit,
      formattedMessages,
      providerOptions,
      signal,
    }),
  synthesize: ({ aiModel, emit, execution, formattedMessages, plan, providerOptions, signal }) =>
    synthesizeResearch({
      aiModel,
      emit,
      executionResult: execution as ResearchExecutionResult,
      formattedMessages,
      planResult: plan as ResearchPlanResult,
      providerOptions,
      signal,
    }),
};

export const researchTaskExecutor = new ResearchTaskExecutor({
  loadMessages: (payload, limit) => researchContextRepository.listMessages(
    { actorId: payload.actorId, workspaceId: payload.workspaceId },
    payload.runId,
    limit,
  ),
  pipeline,
  prepareResources,
  worker: researchRunWorker,
});

async function prepareResources(
  run: GenerationRunRecord,
  messages: ResearchExecutionMessage[],
): Promise<PreparedResearchResources> {
  const model = MODELS_REGISTRY.find((candidate) => candidate.id === run.modelId);
  if (!model || model.provider !== run.provider) {
    throw new ResearchExecutionContractError();
  }
  if (run.credentialSource === 'byok' && !run.credentialId) {
    throw new ResearchExecutionContractError();
  }
  const modelCredential = await providerCredentialResolver.resolveModelProvider(
    {
      actorId: run.initiatedByActorId,
      workspaceId: run.workspaceId,
    },
    model.provider as ModelCredentialProvider,
    run.credentialSource === 'byok'
      ? { credentialId: run.credentialId!, source: 'byok' }
      : { source: 'platform' },
  );
  const keys: ProviderKeys = {
    geminiKey: null,
    inceptionKey: null,
    mistralKey: null,
    nvidiaKey: null,
    openrouterKey: null,
    perplexityKey: null,
    zenmuxKey: null,
  };
  const fieldByProvider: Record<ModelCredentialProvider, keyof ProviderKeys> = {
    google: 'geminiKey',
    inception: 'inceptionKey',
    mistral: 'mistralKey',
    nvidia: 'nvidiaKey',
    openrouter: 'openrouterKey',
    perplexity: 'perplexityKey',
    zenmux: 'zenmuxKey',
  };
  keys[fieldByProvider[model.provider]] = modelCredential.apiKey;

  const store = getPlatformCredentialStore();
  const availability = store.availability().search;
  const searchKeys: PreparedResearchResources['searchKeys'] = {
    exaKey: availability.exa ? store.resolveSearchProvider('exa') : null,
    firecrawlKey: availability.firecrawl
      ? store.resolveSearchProvider('firecrawl')
      : null,
    tavilyKey: availability.tavily
      ? store.resolveSearchProvider('tavily')
      : null,
  };
  if (!searchKeys.exaKey && !searchKeys.firecrawlKey && !searchKeys.tavilyKey) {
    throw new ResearchExecutionContractError();
  }

  return {
    aiModel: createProviderModel(model, keys, 'research'),
    formattedMessages: messages.map((message) => ({
      content: message.content || (message.role === 'assistant' ? '...' : ''),
      role: message.role === 'user' ? 'user' : 'assistant',
    })),
    plannerProviderOptions: buildPlannerProviderOptions(model, model.id),
    searchKeys,
    synthesisProviderOptions: buildSynthesisProviderOptions(model, model.id),
  };
}
