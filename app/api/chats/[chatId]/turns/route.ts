import {
  chatApiErrorResponse,
  chatTurnReservationResponse,
  readChatTurnJson,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { chatTurnService } from '@/lib/chats/turn-service.server';
import { ChatValidationError, parseChatId } from '@/lib/chats/validation';
import { auditChatTurnStarted, auditRunDispatched } from '@/lib/security/cloud-audit.server';
import { readModelCredentialSelectionHeaders } from '@/lib/credentials/provider-selection';
import { researchSubmissionService } from '@/lib/research/submission.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ChatTurnsRouteContext {
  params: Promise<{ chatId: string }>;
}

export async function POST(
  request: Request,
  routeContext: ChatTurnsRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chats.turns',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireChatSameOrigin(request);
    const { chatId } = await routeContext.params;
    const parsedChatId = parseChatId(chatId);
    const input = await readChatTurnJson(request);
    const operation = new URL(request.url).searchParams.get('operation');
    if (operation !== null && operation !== 'research') {
      throw new ChatValidationError();
    }
    const receipt = operation === 'research'
      ? await researchSubmissionService.reserveAndDispatch(
          chatId,
          input,
          readModelCredentialSelectionHeaders(request.headers),
        )
      : await chatTurnService.reserve(chatId, input);

    if (operation === 'research' && !receipt.replayed) {
      await Promise.all([
        auditChatTurnStarted(request, security.context, {
          attempt: 1,
          chatId: parsedChatId,
          replayed: receipt.replayed,
          runId: receipt.runId,
        }),
        auditRunDispatched(request, security.context, {
          attempt: 1,
          operation: 'research',
          replayed: receipt.replayed,
          runId: receipt.runId,
        }),
      ]);
    }
    return chatTurnReservationResponse(receipt);
  } catch (error) {
    return chatApiErrorResponse(error);
  }
}
