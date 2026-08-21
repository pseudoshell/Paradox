export const runtime = 'nodejs';

import { injectArtifactRequestContext } from '../_lib/artifact-context';
import { MODELS_REGISTRY } from '@/lib/models';
import {
  createProviderModel,
  readChatRequestHeaders,
} from '../_lib/providers';
import {
  credentialErrorResponse,
  providerKeysForResolvedCredential,
  resolveRequestModelCredential,
} from '../_lib/model-credentials.server';
import { formatResearchMessages } from './_lib/messages';
import {
  buildPlannerProviderOptions,
  buildSynthesisProviderOptions,
} from './_lib/providers';
import { createResearchStreamResponse } from './_lib/stream-response';
import type { ResearchRequestBody } from './_lib/types';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export async function POST(req: Request) {
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.chat.research',
      maxHits: 10,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    const rawBody = await req.json();

    const { messages, model, systemPrompt, artifactContext } = rawBody as ResearchRequestBody;
    console.log(`[DEEP RESEARCH API] Request: model=${model}, messages=${messages?.length}`);

    const modelConfig = MODELS_REGISTRY.find((candidate) => candidate.id === model);
    if (!modelConfig) {
      return new Response(JSON.stringify({ error: `Unsupported model: ${model}` }), {
        status: 400,
      });
    }

    const requestHeaders = readChatRequestHeaders(req);
    const searchKeys = {
      tavilyKey: requestHeaders.searchKeys.tavilyKey || process.env.TAVILY_API_KEY,
      exaKey: requestHeaders.searchKeys.exaKey || process.env.EXA_API_KEY,
      firecrawlKey:
        requestHeaders.searchKeys.firecrawlKey || process.env.FIRECRAWL_API_KEY,
    };

    let aiModel: ReturnType<typeof createProviderModel>;
    try {
      // Provider credentials resolve from the platform/vault boundary — raw
      // client key headers are never trusted.
      const credential = await resolveRequestModelCredential(
        req,
        modelConfig.provider,
      );
      aiModel = createProviderModel(
        modelConfig,
        providerKeysForResolvedCredential(modelConfig.provider, credential.apiKey),
        'research',
      );
    } catch (error: unknown) {
      const credentialResponse = credentialErrorResponse(error);
      if (credentialResponse) return credentialResponse;
      const msg = error instanceof Error ? error.message : 'Invalid provider configuration';
      return new Response(JSON.stringify({ error: msg }), { status: 400 });
    }

    const formattedMessages = injectArtifactRequestContext(
      formatResearchMessages(messages),
      artifactContext,
    );
    console.log(`[DEEP RESEARCH] Prepared ${formattedMessages.length} messages.`);

    return createResearchStreamResponse({
      formattedMessages,
      aiModel,
      systemPrompt,
      searchKeys,
      plannerProviderOptions: buildPlannerProviderOptions(modelConfig, model),
      synthesisProviderOptions: buildSynthesisProviderOptions(modelConfig, model),
      signal: req.signal,
    });
  } catch (error: unknown) {
    console.error('[Deep Research API] Top-level error:', error);
    const msg = error instanceof Error ? error.message : 'Internal server error';
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 500 },
    );
  }
}
