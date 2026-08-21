import { type NextRequest } from 'next/server';
import { requireServerActorContext } from '@/lib/auth/server';
import {
  createRepositoryRunEventStreamSource,
  iterateRunEventStream,
} from '@/lib/runs/event-stream';
import { runApiErrorResponse } from '@/lib/runs/http.server';
import { runEventRepository } from '@/lib/runs/repository.server';
import { parseReplayCursor } from '@/lib/runs/stream-protocol';
import { parseRunId } from '@/lib/runs/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.runs.stream',
      maxHits: 240,
      windowType: '1m',
      requireSameOrigin: false,
    });

    if (security instanceof Response) return security;
    const { runId: rawRunId } = await params;
    const runId = parseRunId(rawRunId);
    const context = await requireServerActorContext();

    const initialRun = await runEventRepository.readRun(context, runId);
    const afterSequence = parseReplayCursor(
      request.headers.get('last-event-id'),
      request.nextUrl.searchParams.get('afterSequence'),
    );
    const frames = iterateRunEventStream(
      createRepositoryRunEventStreamSource(runEventRepository, context, runId),
      {
        afterSequence,
        initialRun,
        signal: request.signal,
      },
    );
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async cancel() {
        await frames.return();
      },
      async pull(controller) {
        try {
          const frame = await frames.next();
          if (frame.done) {
            controller.close();
          } else {
            controller.enqueue(encoder.encode(frame.value));
          }
        } catch (error) {
          controller.error(error);
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Cache-Control': 'private, no-cache, no-store, no-transform',
        'Connection': 'keep-alive',
        'Content-Type': 'text/event-stream',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    return runApiErrorResponse(error);
  }
}
