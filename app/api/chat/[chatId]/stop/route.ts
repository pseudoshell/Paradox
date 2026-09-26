import { type NextRequest } from 'next/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { stopActiveStream } from '@/lib/streaming/paradox-resumable-stream.server';
import { chatPersistenceService } from '@/lib/chats/service.server';
import { chatApiErrorResponse } from '@/lib/chats/http.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chat.stop',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: true,
    });
    if (security instanceof Response) return security;

    const { chatId } = await params;
    if (!chatId) {
      return new Response(JSON.stringify({ error: 'chatId is required' }), { status: 400 });
    }

    // Authorize: ensure requester has access to chatId
    try {
      await chatPersistenceService.readChat(chatId);
    } catch (authError) {
      return chatApiErrorResponse(authError);
    }

    const stopped = await stopActiveStream(chatId);
    return Response.json({ ok: true, stopped });
  } catch (error) {
    console.error('[Paradox Stream] Error stopping active stream:', error);
    return new Response(JSON.stringify({ error: 'Failed to stop stream' }), { status: 500 });
  }
}
