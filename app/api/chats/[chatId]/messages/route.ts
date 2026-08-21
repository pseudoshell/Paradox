import { type NextRequest } from 'next/server';
import {
  chatApiErrorResponse,
  messagePageResponse,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { parseMessageListSearchParams } from '@/lib/chats/pagination';
import { chatPersistenceService } from '@/lib/chats/service.server';
import { parseChatId } from '@/lib/chats/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatMessagesRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function GET(
  request: NextRequest,
  routeContext: ChatMessagesRouteContext,
) {
  try {
    const { chatId: rawChatId } = await routeContext.params;
    const chatId = parseChatId(rawChatId);
    const query = parseMessageListSearchParams(
      request.nextUrl.searchParams,
      chatId,
    );
    const page = await chatPersistenceService.listMessages(query);
    return messagePageResponse(page);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  routeContext: ChatMessagesRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.messages',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireChatSameOrigin(request);
    const { chatId: rawChatId } = await routeContext.params;
    const chatId = parseChatId(rawChatId);
    const body = await request.json();
    const message = await chatPersistenceService.appendMessage({
      ...body,
      chatId,
    });
    return Response.json({ message }, { status: 201 });
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
