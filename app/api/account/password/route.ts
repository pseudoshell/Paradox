import { NextResponse } from 'next/server';
import { passwordChangeSchema } from '@/lib/auth/form-validation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function failure(code: string, error: string, status: number, retryable: boolean) {
  return NextResponse.json({ code, error, retryable }, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.account.password',
      maxHits: 10,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const parsed = passwordChangeSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return failure('INVALID_INPUT', 'Check the password fields and try again.', 400, false);
    }

    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) {
      return failure('UNAUTHENTICATED', 'Authentication is required.', 401, false);
    }

    // Re-authenticate before rotating the secret: a borrowed session must not be
    // enough to lock the real owner out of their account.
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email,
      password: parsed.data.currentPassword,
    });
    if (verifyError) {
      const throttled = verifyError.status === 429;
      return failure(
        throttled ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CURRENT_PASSWORD',
        throttled
          ? 'Too many attempts. Try again in a few minutes.'
          : 'That password is not correct.',
        throttled ? 429 : 400,
        throttled,
      );
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: parsed.data.newPassword,
    });
    if (updateError) {
      console.error('password update failed:', updateError.message);
      return failure(
        'PASSWORD_UPDATE_FAILED',
        'The password could not be changed. Try again.',
        500,
        true,
      );
    }

    // A password change ends every other session; the one making the change stays.
    const { error: revokeError } = await supabase.auth.signOut({ scope: 'others' });
    if (revokeError) {
      console.error('session revoke after password change failed:', revokeError.message);
    }

    await logRequestSecurityEvent(request, security.context, {
      details: { otherSessionsRevoked: !revokeError },
      eventType: 'account.password_changed',
      targetResource: 'account.password',
    });

    return NextResponse.json(
      { ok: true, otherSessionsRevoked: !revokeError },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error('change password request failed:', error);
    return failure('PASSWORD_UNAVAILABLE', 'The password could not be changed.', 500, true);
  }
}
