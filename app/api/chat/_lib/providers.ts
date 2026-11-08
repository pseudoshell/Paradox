import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { extractReasoningMiddleware, wrapLanguageModel } from 'ai';
import type { ModelConfig } from '@/lib/models';
import { getPerplexityModel } from '@/lib/perplexity';
import {
  WEB_SEARCH_MODE_HEADER,
  parseWebSearchMode,
  webSearchModeAllowsTools,
} from '@/lib/search/web-search-mode';
import type {
  ChatRequestHeaders,
  ProviderKeys,
  SearchRequestHeaders,
} from './types';

interface CreateProviderModelOptions {
  searchEnabled?: boolean;
}

export function readChatRequestHeaders(req: Request): ChatRequestHeaders {
  const searchHeaders = readSearchRequestHeaders(req);
  return {
    providerKeys: {
      geminiKey: req.headers.get('x-api-key-gemini'),
      mistralKey: req.headers.get('x-api-key-mistral'),
      perplexityKey: req.headers.get('x-api-key-perplexity'),
      zenmuxKey: req.headers.get('x-api-key-zenmux'),
      inceptionKey: req.headers.get('x-api-key-inception'),
      nvidiaKey: req.headers.get('x-api-key-nvidia'),
      openrouterKey: req.headers.get('x-api-key-openrouter'),
    },
    ...searchHeaders,
  };
}

export function readSearchRequestHeaders(req: Request): SearchRequestHeaders {
  const mode = parseWebSearchMode(req.headers.get(WEB_SEARCH_MODE_HEADER));
  return {
    searchEnabled: webSearchModeAllowsTools(mode),
  };
}

export function createProviderModel(
  config: ModelConfig,
  keys: ProviderKeys,
  perplexityMode: 'chat' | 'research',
  options: CreateProviderModelOptions = {},
): any {
  const baseModel = (() => {
    if (config.provider === 'google') {
      if (!keys.geminiKey) throw new Error('Google Gemini API key is missing');
      return createGoogleGenerativeAI({ apiKey: keys.geminiKey })(config.id);
    }
    if (config.provider === 'mistral') {
      if (!keys.mistralKey) throw new Error('Mistral API key is missing');
      return createMistral({ apiKey: keys.mistralKey })(config.id);
    }
    if (config.provider === 'perplexity') {
      if (!keys.perplexityKey) throw new Error('Perplexity API key is missing');
      const reasoningEffort = config.agentApi?.reasoningEffort
        ?? (config.tags.includes('Reasoning') ? 'medium' : undefined);
      return getPerplexityModel(keys.perplexityKey, config.id, perplexityMode, {
        reasoningEffort,
        searchEnabled: options.searchEnabled,
      });
    }
    if (config.provider === 'zenmux') {
      if (!keys.zenmuxKey) throw new Error('ZenMux API key is missing');
      return createOpenAI({
        apiKey: keys.zenmuxKey,
        baseURL: 'https://zenmux.ai/api/v1',
      }).chat(config.id);
    }
    if (config.provider === 'inception') {
      if (!keys.inceptionKey) throw new Error('Inception Labs API key is missing');
      return createOpenAI({
        apiKey: keys.inceptionKey,
        baseURL: 'https://api.inceptionlabs.ai/v1',
      }).chat(config.id);
    }
    if (config.provider === 'nvidia') {
      if (!keys.nvidiaKey) throw new Error('NVIDIA API key is missing');
      return createOpenAI({
        apiKey: keys.nvidiaKey,
        baseURL: 'https://integrate.api.nvidia.com/v1',
      }).chat(config.id);
    }
    if (config.provider === 'openrouter') {
      if (!keys.openrouterKey) throw new Error('OpenRouter API key is missing');
      return createOpenAI({
        apiKey: keys.openrouterKey,
        baseURL: 'https://openrouter.ai/api/v1',
        headers: {
          'HTTP-Referer': 'https://paradox.app',
          'X-Title': 'Paradox',
        },
      }).chat(config.id);
    }
    throw new Error(`Unsupported provider: ${config.provider}`);
  })();

  if (
    config.provider === 'nvidia' ||
    config.provider === 'zenmux' ||
    config.provider === 'inception' ||
    config.provider === 'openrouter' ||
    config.provider === 'perplexity'
  ) {
    return wrapLanguageModel({
      model: baseModel,
      middleware: extractReasoningMiddleware({ tagName: 'think' }),
    });
  }

  return baseModel;
}

export function createChatModel(
  config: ModelConfig,
  keys: ProviderKeys,
  options: CreateProviderModelOptions = {},
): any {
  return createProviderModel(config, keys, 'chat', options);
}

export function buildProviderOptions(
  modelConfig: ModelConfig,
  model: string,
  canUseTools: boolean,
): Record<string, any> {
  const providerOptions: Record<string, any> = {};

  if (modelConfig.provider === 'google') {
    const isReasoningModel =
      modelConfig.tags.includes('Reasoning') ||
      model.includes('pro') ||
      model.includes('3.8') ||
      model.includes('3.7') ||
      model.includes('3.6') ||
      model.includes('3.5') ||
      model.includes('3.1') ||
      model.includes('2.5');
    providerOptions.google = {
      thinkingConfig: isReasoningModel
        ? {
            thinkingBudget: canUseTools ? 0 : 2048,
          }
        : undefined,
    };
  }

  if (modelConfig.provider === 'zenmux' || modelConfig.provider === 'nvidia') {
    const isReasoningModel =
      model.includes('glm-') ||
      model.includes('pro') ||
      model.includes('reasoning') ||
      model.includes('gpt-oss') ||
      model.includes('nemotron') ||
      model.includes('step-') ||
      model.includes('stepfun') ||
      model.includes('medium-3.5');

    let extraBody: Record<string, any> = {};
    if (!canUseTools) {
      if (model === 'nvidia/nemotron-3.5-lightning-30b-a3b') {
        extraBody = {
          reasoning_budget: 16384,
          chat_template_kwargs: { enable_thinking: true },
        };
      } else if (model === 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning') {
        extraBody = {
          reasoning_budget: 16384,
          chat_template_kwargs: { enable_thinking: true },
        };
      } else if (model === 'nvidia/nvidia-nemotron-nano-9b-v2') {
        extraBody = {
          min_thinking_tokens: 1024,
          max_thinking_tokens: 2048,
        };
      } else if (model === 'mistralai/mistral-medium-3.5-128b') {
        extraBody = {
          reasoning_effort: 'high',
        };
      }
    }

    providerOptions.openai = {
      parallelToolCalls: false,
      ...(isReasoningModel && modelConfig.provider === 'zenmux'
        ? {
            reasoningEffort: 'medium',
            reasoningSummary: 'detailed',
          }
        : {}),
      ...(Object.keys(extraBody).length > 0 ? { extraBody } : {}),
    };
  }

  if (modelConfig.provider === 'perplexity') {
    const isReasoning =
      modelConfig.tags.includes('Reasoning') ||
      Boolean(modelConfig.agentApi?.reasoningEffort);
    providerOptions.openai = {
      store: false,
      ...(isReasoning ? {
        forceReasoning: true,
        reasoningEffort: modelConfig.agentApi?.reasoningEffort ?? 'medium',
      } : {}),
    };
  }

  return providerOptions;
}
