import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { generateObject, generateText } from 'ai';
import { z } from 'zod';
import { MODELS_REGISTRY } from '@/lib/models';
import { getPerplexityModel } from '@/lib/perplexity';
import {
  providerKeysForResolvedCredential,
  resolveRequestModelCredential,
} from '../_lib/model-credentials.server';
import { readChatTurnJson } from '@/lib/chats/http.server';
import { ChatApiRequestError } from '@/lib/chats/pagination';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let fallbackTitle = 'New Chat';
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.chat.title',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    const rawBody = (await readChatTurnJson(req)) as { firstQuery?: unknown; modelMode?: unknown; fallbackTitle?: unknown } | null;
    const firstQuery = typeof rawBody?.firstQuery === 'string' ? rawBody.firstQuery : '';
    const fallbackParam = typeof rawBody?.fallbackTitle === 'string' ? rawBody.fallbackTitle : '';
    const modelMode = typeof rawBody?.modelMode === 'string' ? rawBody.modelMode : undefined;

    const cleanQuery = (firstQuery.trim() || fallbackParam.trim() || 'New Chat').slice(0, 2000);
    const boundedQuery = cleanQuery.slice(0, 2000);

    // Quick fallback title from the query itself (used when all model calls fail)
    fallbackTitle = cleanQuery.split(/\s+/).slice(0, 4).join(' ').substring(0, 30) || 'New Chat';

    const modelConfig =
      MODELS_REGISTRY.find(m => m.id === modelMode) ||
      MODELS_REGISTRY.find(m => m.id === 'google/gemini-3-flash-preview') ||
      MODELS_REGISTRY.find(m => m.id === 'gemini-2.5-flash') ||
      MODELS_REGISTRY[0];
    const credential = await resolveRequestModelCredential(
      req,
      modelConfig.provider,
    );
    const providerKeys = providerKeysForResolvedCredential(
      modelConfig.provider,
      credential.apiKey,
    );

    let aiModel: any;

    try {
      if (modelConfig.provider === 'google') {
        if (!providerKeys.geminiKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const google = createGoogleGenerativeAI({ apiKey: providerKeys.geminiKey });
        aiModel = google(modelConfig.id);
      } else if (modelConfig.provider === 'mistral') {
        if (!providerKeys.mistralKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const mistral = createMistral({ apiKey: providerKeys.mistralKey });
        aiModel = mistral(modelConfig.id);
      } else if (modelConfig.provider === 'perplexity') {
        if (!providerKeys.perplexityKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        aiModel = getPerplexityModel(providerKeys.perplexityKey, modelConfig.id, 'title', {
          reasoningEffort: modelConfig.agentApi?.reasoningEffort,
        });
      } else if (modelConfig.provider === 'zenmux') {
        if (!providerKeys.zenmuxKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const zenmux = createOpenAI({
          apiKey: providerKeys.zenmuxKey,
          baseURL: 'https://zenmux.ai/api/v1',
        });
        aiModel = zenmux.chat(modelConfig.id);
      } else if (modelConfig.provider === 'nvidia') {
        if (!providerKeys.nvidiaKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const nvidia = createOpenAI({
          apiKey: providerKeys.nvidiaKey,
          baseURL: 'https://integrate.api.nvidia.com/v1',
        });
        aiModel = nvidia.chat(modelConfig.id);
      } else if (modelConfig.provider === 'inception') {
        if (!providerKeys.inceptionKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const inception = createOpenAI({
          apiKey: providerKeys.inceptionKey,
          baseURL: 'https://api.inceptionlabs.ai/v1',
        });
        aiModel = inception.chat(modelConfig.id);
      } else if (modelConfig.provider === 'openrouter') {
        if (!providerKeys.openrouterKey) {
          return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const openrouter = createOpenAI({
          apiKey: providerKeys.openrouterKey,
          baseURL: 'https://openrouter.ai/api/v1',
        });
        aiModel = openrouter.chat(modelConfig.id);
      }
    } catch {
      // If provider initialization fails, return fallback title
      return new Response(JSON.stringify({ title: fallbackTitle }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    let title = '';
    try {
      const { object } = await generateObject({
        model: aiModel,
        maxRetries: 1,
        schema: z.object({
          title: z.string().max(40).describe('A short, descriptive, 2-4 word title summarizing the user query. Do not include quotes, markdown, or punctuation.'),
        }),
        prompt: `Generate a short, clean, descriptive chat title of 2 to 4 words summarizing this first user query. Do not include quotes, markdown, or punctuation:\n\n"${boundedQuery}"`,
      });
      title = object.title;
    } catch (err) {
      console.warn('generateObject failed, falling back to generateText for title:', (err as Error).message);
      try {
        const { text } = await generateText({
          model: aiModel,
          maxRetries: 1,
          prompt: `Generate a short, clean, descriptive chat title of 2 to 4 words summarizing this first user query. Return ONLY the title itself, with no quotes, markdown, or punctuation. Do not write anything else:\n\n"${boundedQuery}"`,
        });
        title = text.trim().replace(/^["']|["']$/g, '');
      } catch (fallbackErr) {
        console.warn('generateText title fallback also failed, using query substring:', (fallbackErr as Error).message);
        title = fallbackTitle;
      }
    }

    return new Response(JSON.stringify({ title: title || fallbackTitle }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    if (error instanceof ChatApiRequestError) {
      return Response.json(
        { code: error.code, error: error.message, retryable: error.retryable },
        { status: error.status },
      );
    }
    // Never return 500 for title generation — always return a usable title
    console.error('Error generating title:', error);
    return new Response(JSON.stringify({ title: fallbackTitle }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
