import { type NextRequest } from 'next/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import {
  createResumedStreamResponse,
  encodeDoneFrame,
  DONE_FRAME,
} from '@/lib/streaming/paradox-resumable-stream.server';
import { chatPersistenceService } from '@/lib/chats/service.server';
import { isCheckpointStale, turnCheckpointRepository } from '@/lib/streaming/turn-checkpoint.server';
import { chatApiErrorResponse } from '@/lib/chats/http.server';
import {
  CHAT_STREAM_PROTOCOL,
  encodeChatStreamMessage,
} from '@/lib/streaming/chat-stream-protocol';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60; // Hobby caps functions at 60s; raise to 3600 on Pro to resume hour-long turns.


const CHECKPOINT_POLL_MS = 800;

/**
 * Follows a running turn through its durable checkpoint.
 *
 * The client speaks the same protocol as a buffered stream: replace frames with
 * increasing ids, then a done frame when the turn settles. It costs one small
 * query per poll and only runs while a turn is actually in flight.
 */
function createCheckpointTailResponse(
  chatId: string,
  initialContent: string,
  afterSequence: number,
): Response {
  const encoder = new TextEncoder();
  let sequence = afterSequence >= 0 ? afterSequence : -1;
  let content = initialContent;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    closed = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emitReplace = (text: string) => {
        sequence += 1;
        controller.enqueue(encoder.encode(encodeChatStreamMessage(text, { id: sequence })));
      };
      const emitDone = (messageId?: string, position?: number) => {
        sequence += 1;
        controller.enqueue(encoder.encode(encodeDoneFrame({ messageId, position }, { id: sequence })));
      };

      if (content.trim()) emitReplace(content);

      const poll = async () => {
        if (closed) return;
        try {
          const next = await turnCheckpointRepository.read(chatId);
          if (!next) {
            // The turn finished and cleared its checkpoint: deliver the answer
            // it persisted, so the reader ends on the authoritative text.
            const page = await chatPersistenceService.listMessages({
              chatId,
              direction: 'backward',
              beforePosition: null,
              limit: 1,
            });
            const message = page.items.find((item) => item.role === 'assistant');
            if (message && message.content !== content) emitReplace(message.content);
            emitDone(message?.id, message?.position);
            stop();
            try { controller.close(); } catch {}
            return;
          }
          if (isCheckpointStale(next.updatedAt)) {
            // Nobody is advancing the turn any more; the sweep will persist
            // whatever it produced, and history will show it.
            stop();
            try { controller.close(); } catch {}
            return;
          }
          if (next.content !== content) {
            content = next.content;
            emitReplace(content);
          }
          timer = setTimeout(poll, CHECKPOINT_POLL_MS);
        } catch {
          stop();
          try { controller.close(); } catch {}
        }
      };

      timer = setTimeout(poll, CHECKPOINT_POLL_MS);
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Transfer-Encoding': 'chunked',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Content-Encoding': 'none',
      'X-Paradox-Stream-Protocol': CHAT_STREAM_PROTOCOL,
      'X-Paradox-Resumed': 'checkpoint',
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ chatId: string }> },
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.chat.stream',
      maxHits: 240,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;

    const { chatId } = await params;
    if (!chatId) {
      return new Response(JSON.stringify({ error: 'chatId is required' }), { status: 400 });
    }

    // Authorize chat access: ensure the requesting user owns/can access this chat
    try {
      await chatPersistenceService.readChat(chatId);
    } catch (authError) {
      return chatApiErrorResponse(authError);
    }

    // A probe asks "is a turn running for this chat?" and nothing else. It must
    // not replay an answer that already finished, or every chat open would
    // re-deliver its last message.
    const isProbe = request.nextUrl.searchParams.get('probe') === '1';

    // Parse resumption cursor if provided
    const afterSequenceParam = request.nextUrl.searchParams.get('afterSequence');
    const lastEventId = request.headers.get('Last-Event-ID');
    let afterSequence = -1;
    if (afterSequenceParam !== null) {
      const parsed = parseInt(afterSequenceParam, 10);
      if (!Number.isNaN(parsed)) afterSequence = parsed;
    } else if (lastEventId) {
      const parsed = parseInt(lastEventId, 10);
      if (!Number.isNaN(parsed)) afterSequence = parsed;
    }

    // 1. Check if an active stream exists in Cloud Redis
    const resumedStreamResponse = await createResumedStreamResponse(chatId, { afterSequence });
    if (resumedStreamResponse) {
      return resumedStreamResponse;
    }

    // 2. No live buffer. A turn still writes its answer to a durable checkpoint
    //    on a throttle, which is how a reader follows it when Redis is absent,
    //    was flushed, or the process that owned the turn died. Tail it.
    try {
      const checkpoint = await turnCheckpointRepository.read(chatId);
      if (checkpoint && !isCheckpointStale(checkpoint.updatedAt)) {
        return createCheckpointTailResponse(chatId, checkpoint.content, afterSequence);
      }
    } catch (checkpointError) {
      console.warn('[Paradox Stream] Failed to read a turn checkpoint:', checkpointError);
    }

    if (isProbe) {
      return new Response(null, { status: 204 });
    }

    // 2. If no active stream in Redis, the generation may have finished while the user was refreshing.
    // Fetch the latest messages from Supabase/Postgres to check if the assistant response recently concluded.
    try {
      // The newest message, not the newest of the oldest hundred: a forward
      // page starts at position 0, so reversing it answered with history.
      const messagesPage = await chatPersistenceService.listMessages({
        chatId,
        direction: 'backward',
        beforePosition: null,
        limit: 1,
      });
      const recentAssistantMessage = messagesPage.items.find((msg) => msg.role === 'assistant');

      if (recentAssistantMessage) {
        const messageAgeMs = Date.now() - new Date(recentAssistantMessage.createdAt).getTime();
        // If created within the last 120 seconds, deliver the completed turn to finalize the client
        if (messageAgeMs < 120_000) {
          const contentSeq = afterSequence >= 0 ? afterSequence + 1 : 0;
          const doneSeq = contentSeq + 1;
          const encoder = new TextEncoder();
          const singleTurnStream = new ReadableStream<Uint8Array>({
            start(controller) {
              // Replace, never append: the reader may already hold a prefix of
              // this answer from the connection it lost.
              controller.enqueue(
                encoder.encode(encodeChatStreamMessage(recentAssistantMessage.content, { id: contentSeq })),
              );
              controller.enqueue(
                encoder.encode(
                  encodeDoneFrame({
                    messageId: recentAssistantMessage.id,
                    position: recentAssistantMessage.position,
                  }, { id: doneSeq }),
                ),
              );
              controller.close();
            },
          });

          return new Response(singleTurnStream, {
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Transfer-Encoding': 'chunked',
              'Cache-Control': 'no-cache, no-transform',
              Connection: 'keep-alive',
              'X-Accel-Buffering': 'no',
              'Content-Encoding': 'none',
              'X-Paradox-Stream-Protocol': CHAT_STREAM_PROTOCOL,
              'X-Paradox-Resumed': 'cached-turn',
            },
          });
        }
      }
    } catch (dbError) {
      console.warn('[Paradox Stream] Failed to check completed turn fallback in DB:', dbError);
    }

    // No active or recent stream found
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('[Paradox Stream] Error in stream resumption route:', error);
    return new Response(JSON.stringify({ error: 'Internal streaming error' }), { status: 500 });
  }
}
