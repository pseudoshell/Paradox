import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { completeProductAuthSession } from '@/lib/auth/callback.server';
import { resolveSafeReturnUrl } from '@/lib/auth/http';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  'email',
  'email_change',
  'invite',
  'magiclink',
  'recovery',
  'signup',
]);

function authFailure(request: NextRequest): NextResponse {
  const destination = new URL('/auth/product/error', request.url);
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const requestedType = request.nextUrl.searchParams.get('type');

  if (
    !tokenHash ||
    !requestedType ||
    !EMAIL_OTP_TYPES.has(requestedType as EmailOtpType)
  ) {
    return authFailure(request);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: requestedType as EmailOtpType,
  });

  if (error) {
    return authFailure(request);
  }

  try {
    await completeProductAuthSession(supabase);
  } catch {
    return authFailure(request);
  }

  const destination = resolveSafeReturnUrl(
    request.url,
    request.nextUrl.searchParams.get('next'),
  );
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
