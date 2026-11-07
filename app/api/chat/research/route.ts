export const runtime = 'nodejs';

import { injectArtifactRequestContext } from '../_lib/artifact-context';
import { MODELS_REGISTRY } from '@/lib/models';
import {
  createProviderModel,
  readSearchRequestHeaders,
} from '../_lib/providers';
import { resolvePlatformSearchKeys } from '../_lib/tools';
import {
  credentialErrorResponse,
  providerKeysForResolvedCredential,
  resolveRequestModelCredential,
} from '../_lib/model-credentials.server';
import { formatResearchMessages } from './_lib/messages';
import { pdfInputRefusal } from '@/lib/providers/pdf-input-guard.server';
import {
  buildPlannerProviderOptions,
  buildSynthesisProviderOptions,
} from './_lib/providers';
import { createResearchStreamResponse } from './_lib/stream-response';
import type { ResearchRequestBody } from './_lib/types';
import { readChatTurnJson } from '@/lib/chats/http.server';
import { ChatApiRequestError } from '@/lib/chats/pagination';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { hydrateConversationContext } from '@/lib/chats/server-context-hydration.server';

export async function POST(req: Request) {
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.chat.research',
      maxHits: 10,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    const rawBody = (await readChatTurnJson(req)) as ResearchRequestBody & {
      connectorInstallationIds?: string[];
      isTemporary?: boolean;
    };
    if (rawBody.connectorInstallationIds?.length) {
      return new Response(
        JSON.stringify({
          error:
            'Connected apps are not currently supported in Deep Research mode. Please switch to standard chat mode to use connected apps.',
        }),
        { status: 400 },
      );
    }
    const isTemporary = req.headers.get('x-temporary-chat') === 'true' || Boolean(rawBody.isTemporary);
    const { chatId, messages, model, systemPrompt, artifactContext } = rawBody;
    console.log(`[DEEP RESEARCH API] Request: model=${model}, messages=${messages?.length}`);

    const modelConfig = MODELS_REGISTRY.find((candidate) => candidate.id === model);
    if (!modelConfig) {
      return new Response(JSON.stringify({ error: `Unsupported model: ${model}` }), {
        status: 400,
      });
    }

    const requestHeaders = readSearchRequestHeaders(req);
    const searchKeys = resolvePlatformSearchKeys();

    let aiModel: ReturnType<typeof createProviderModel>;
    let modelApiKey: string | null = null;
    try {
      // Provider credentials resolve from the platform/vault boundary — raw
      // client key headers are never trusted.
      const credential = await resolveRequestModelCredential(
        req,
        modelConfig.provider,
      );
      modelApiKey = typeof credential.apiKey === 'string' ? credential.apiKey : null;
      aiModel = createProviderModel(
        modelConfig,
        providerKeysForResolvedCredential(modelConfig.provider, credential.apiKey),
        'research',
      );
    } catch (error: unknown) {
      const credentialResponse = credentialErrorResponse(error);
      if (credentialResponse) return credentialResponse;
      console.error('[Deep Research] Provider initialization failed:', error);
      return new Response(
        JSON.stringify({ error: 'The research service could not be initialized.' }),
        { status: 400 },
      );
    }

    const conversationMessages = await hydrateConversationContext({
      chatId: isTemporary ? undefined : chatId,
      incomingMessages: messages || [],
      isTemporary,
      context: security.context,
    });

    const pdfRefusal = await pdfInputRefusal({
      apiKey: modelApiKey,
      messages: conversationMessages,
      model: modelConfig,
    });
    if (pdfRefusal) {
      console.warn(`[DEEP RESEARCH] Refusing a request with PDFs: ${pdfRefusal}`);
      return new Response(JSON.stringify({ error: pdfRefusal }), { status: 402 });
    }

    const formattedMessages = injectArtifactRequestContext(
      formatResearchMessages(conversationMessages),
      artifactContext,
    );
    console.log(`[DEEP RESEARCH] Prepared ${formattedMessages.length} messages.`);

    const response = createResearchStreamResponse({
      formattedMessages,
      aiModel,
      systemPrompt,
      searchKeys,
      plannerProviderOptions: buildPlannerProviderOptions(modelConfig, model),
      synthesisProviderOptions: buildSynthesisProviderOptions(modelConfig, model),
      signal: req.signal,
    });
    if (isTemporary) {
      response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      response.headers.set('CDN-Cache-Control', 'no-store');
      response.headers.set('Surrogate-Control', 'no-store');
      response.headers.set('X-Paradox-Temporary', 'true');
    }
    return response;
  } catch (error: unknown) {
    if (error instanceof ChatApiRequestError) {
      return Response.json(
        { code: error.code, error: error.message, retryable: error.retryable },
        { status: error.status },
      );
    }
    console.error('[Deep Research API] Top-level error:', error);
    return new Response(
      JSON.stringify({ error: 'An unexpected error occurred while processing the research request.' }),
      { status: 500 },
    );
  }
}
