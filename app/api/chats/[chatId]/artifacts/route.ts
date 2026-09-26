import { type NextRequest } from 'next/server';
import {
  artifactApiErrorResponse,
  artifactApiResponse,
  readArtifactJson,
  requireArtifactSameOrigin,
} from '@/lib/artifacts/http.server';
import { cloudArtifactPersistenceService } from '@/lib/artifacts/cloud/service.server';
import { parseChatId } from '@/lib/chats/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatArtifactsRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function GET(
  request: NextRequest,
  routeContext: ChatArtifactsRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.artifacts',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const { chatId: rawChatId } = await routeContext.params;
    const chatId = parseChatId(rawChatId);
    const limitParam = request.nextUrl.searchParams.get('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 50;

    const page = await cloudArtifactPersistenceService.list(
      {
        chatId,
        cursor: null,
        limit: isNaN(limit) ? 50 : limit,
      },
      security.context,
    );
    return artifactApiResponse(page);
  } catch (error) {
    return artifactApiErrorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  routeContext: ChatArtifactsRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.artifacts',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireArtifactSameOrigin(request);

    const { chatId: rawChatId } = await routeContext.params;
    const chatId = parseChatId(rawChatId);
    const body = (await readArtifactJson(request)) as Record<string, unknown>;

    const bundle = await cloudArtifactPersistenceService.create(
      {
        ...body,
        chatId,
      },
      security.context,
    );
    return artifactApiResponse({ bundle }, 201);
  } catch (error) {
    return artifactApiErrorResponse(error);
  }
}
