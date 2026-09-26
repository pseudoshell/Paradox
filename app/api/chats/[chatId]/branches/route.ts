import {
  chatApiErrorResponse,
  chatMutationResponse,
  readChatJson,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { chatPersistenceService } from '@/lib/chats/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatBranchesRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function POST(
  request: Request,
  routeContext: ChatBranchesRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.branch',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    requireChatSameOrigin(request);
    const { chatId } = await routeContext.params;
    const input = await readChatJson(request);
    const branch = await chatPersistenceService.branchChat(chatId, input);
    return chatMutationResponse(branch, 201);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
