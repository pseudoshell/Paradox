import { type NextRequest } from 'next/server';
import {
  shareStatusResponse,
  sharingApiErrorResponse,
} from '@/lib/sharing/http.server';
import { chatSharingService } from '@/lib/sharing/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatShareRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function GET(
  request: NextRequest,
  routeContext: ChatShareRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.share.read',
      maxHits: 120,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const { chatId } = await routeContext.params;
    return shareStatusResponse(await chatSharingService.readStatus(chatId));
  } catch (error) {
    return sharingApiErrorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  routeContext: ChatShareRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.share.publish',
      maxHits: 20,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const { chatId } = await routeContext.params;
    return shareStatusResponse(await chatSharingService.publish(chatId));
  } catch (error) {
    return sharingApiErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  routeContext: ChatShareRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.share.refresh',
      maxHits: 20,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const { chatId } = await routeContext.params;
    return shareStatusResponse(await chatSharingService.refresh(chatId));
  } catch (error) {
    return sharingApiErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  routeContext: ChatShareRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.share.revoke',
      maxHits: 20,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const { chatId } = await routeContext.params;
    return shareStatusResponse(await chatSharingService.unpublish(chatId));
  } catch (error) {
    return sharingApiErrorResponse(error);
  }
}
