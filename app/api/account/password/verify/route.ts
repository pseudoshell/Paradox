import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

const verifySchema = z.object({ currentPassword: z.string().min(1).max(128) });

function failure(code: string, error: string, status: number, retryable: boolean) {
  return NextResponse.json({ code, error, retryable }, { status, headers: NO_STORE });
}

/**
 * Confirms the signed-in user knows their current password before the change
 * dialog moves on to the new one. The change endpoint verifies it again; this
 * exists so the first step can fail in place instead of after two more fields.
 */
export async function POST(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.account.password.verify',
      maxHits: 10,
      windowType: '1h',
    });
    if (security instanceof Response) return security;

    const parsed = verifySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return failure('INVALID_INPUT', 'Enter your current password.', 400, false);
    }

    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) {
      return failure('UNAUTHENTICATED', 'Authentication is required.', 401, false);
    }

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password: parsed.data.currentPassword,
    });
    if (error) {
      const throttled = error.status === 429;
      return failure(
        throttled ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CURRENT_PASSWORD',
        throttled
          ? 'Too many attempts. Try again in a few minutes.'
          : 'That password is not correct.',
        throttled ? 429 : 400,
        throttled,
      );
    }

    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error('verify password request failed:', error);
    return failure('PASSWORD_UNAVAILABLE', 'The password could not be checked.', 500, true);
  }
}
