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

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const query = parseChatListSearchParams(request.nextUrl.searchParams);
    const page = await chatPersistenceService.listChats(query);
    return chatPageResponse(page);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    requireChatSameOrigin(request);
    const input = await readChatJson(request);
    const chat = await chatPersistenceService.createChat(input);
    return chatMutationResponse(chat, 201);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
