import { type NextRequest } from 'next/server';
import {
  chatApiErrorResponse,
  chatMutationResponse,
  chatPageResponse,
  readChatJson,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { parseChatListSearchParams } from '@/lib/chats/pagination';
import { chatPersistenceService } from '@/lib/chats/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.list',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const query = parseChatListSearchParams(request.nextUrl.searchParams);
    const page = await chatPersistenceService.listChats(query);
    return chatPageResponse(page);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.create',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    requireChatSameOrigin(request);
    const input = await readChatJson(request);
    const chat = await chatPersistenceService.createChat(input);
    return chatMutationResponse(chat, 201);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
