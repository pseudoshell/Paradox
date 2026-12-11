import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function DELETE(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.account.sessions',
      maxHits: 10,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    if (error) {
      console.error('session revoke failed:', error.message);
      return NextResponse.json(
        { code: 'SESSION_REVOKE_FAILED', error: 'Other sessions could not be ended.', retryable: true },
        { status: 500, headers: NO_STORE },
      );
    }

    await logRequestSecurityEvent(request, security.context, {
      eventType: 'auth.session_revoked',
      targetResource: 'account.sessions',
    });

    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error('revoke sessions request failed:', error);
    return NextResponse.json(
      { code: 'SESSION_REVOKE_FAILED', error: 'Other sessions could not be ended.', retryable: true },
      { status: 500, headers: NO_STORE },
    );
  }
}
