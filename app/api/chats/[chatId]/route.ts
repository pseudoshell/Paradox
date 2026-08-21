import { type NextRequest } from 'next/server';
import {
  chatApiErrorResponse,
  chatDeletionResponse,
  chatMutationResponse,
  readChatJson,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { chatPersistenceService } from '@/lib/chats/service.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function PATCH(
  request: NextRequest,
  routeContext: ChatRouteContext,
) {
  try {
    requireChatSameOrigin(request);
    const { chatId } = await routeContext.params;
    const input = await readChatJson(request);
    const chat = await chatPersistenceService.renameChat(chatId, input);
    return chatMutationResponse(chat);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  routeContext: ChatRouteContext,
) {
  try {
    requireChatSameOrigin(request);
    const { chatId } = await routeContext.params;
    const chat = await chatPersistenceService.deleteChat(chatId);
    return chatDeletionResponse(chat.id);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
