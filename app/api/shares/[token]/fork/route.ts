import { NextResponse, type NextRequest } from 'next/server';
import { readBoundedJson } from '@/lib/chats/bounded-json';
import { sharingApiErrorResponse } from '@/lib/sharing/http.server';
import { chatSharingService } from '@/lib/sharing/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_FORK_BODY_BYTES = 1024;

interface ShareForkRouteContext {
  params: Promise<{ token: string }>;
}

/**
 * Copies a shared chat into the signed-in reader's workspace. The page only
 * offers this when a session exists; the route enforces it regardless.
 */
export async function POST(
  request: NextRequest,
  routeContext: ShareForkRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.shares.fork',
      maxHits: 10,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const { token } = await routeContext.params;
    const body = await readForkBody(request);
    const chatId = await chatSharingService.fork(token, body);

    return NextResponse.json(
      { chatId },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return sharingApiErrorResponse(error);
  }
}

async function readForkBody(request: NextRequest): Promise<{ modelId?: string }> {
  if (!request.headers.get('content-length') && !request.body) return {};

  let payload: unknown;
  try {
    payload = await readBoundedJson(request, MAX_FORK_BODY_BYTES);
  } catch {
    return {};
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const modelId = (payload as { modelId?: unknown }).modelId;
  if (typeof modelId !== 'string' || modelId.length === 0 || modelId.length > 200) {
    return {};
  }
  return { modelId };
}
