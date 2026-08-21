import { NextResponse, type NextRequest } from 'next/server';
import { isSameOriginRequest } from '@/lib/auth/http';
import { requireServerActorContext } from '@/lib/auth/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { logRequestSecurityDenial, logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import type { ActorContext } from '@/lib/auth/context';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    await logRequestSecurityDenial(request, {
      details: {
        method: request.method,
        outcome: 'denied',
        path: new URL(request.url).pathname,
        reason: 'cross_origin',
      },
      eventType: 'security.csrf_denied',
    });
    return NextResponse.json(
      {
        code: 'FORBIDDEN',
        message: 'The request origin is not permitted.',
        request_id: crypto.randomUUID(),
        retryable: false,
      },
      {
        headers: { 'Cache-Control': 'private, no-store' },
        status: 403,
      },
    );
  }

  let context: ActorContext | null = null;
  try {
    context = await requireServerActorContext();
  } catch {
    // Local sign-out remains available even if the durable product context is unavailable.
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signOut({ scope: 'local' });

  if (error) {
    if (context) {
      await logRequestSecurityEvent(request, context, {
        details: { outcome: 'failure' },
        eventType: 'auth.logout',
      });
    }
    return NextResponse.json(
      {
        code: 'INTERNAL_ERROR',
        message: 'The session could not be ended.',
        request_id: crypto.randomUUID(),
        retryable: true,
      },
      {
        headers: { 'Cache-Control': 'private, no-store' },
        status: 500,
      },
    );
  }

  if (context) {
    await logRequestSecurityEvent(request, context, {
      details: { outcome: 'success' },
      eventType: 'auth.logout',
    });
  }

  return new NextResponse(null, {
    headers: { 'Cache-Control': 'private, no-store' },
    status: 204,
  });
}
