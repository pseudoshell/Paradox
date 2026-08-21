import { NextResponse, type NextRequest } from 'next/server';
import { completeProductAuthSession } from '@/lib/auth/callback.server';
import { resolveSafeReturnUrl } from '@/lib/auth/http';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function authFailure(request: NextRequest, requestId: string): NextResponse {
  const destination = new URL('/auth/product/error', request.url);
  destination.searchParams.set('request_id', requestId);
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = crypto.randomUUID();
  const code = request.nextUrl.searchParams.get('code');

  if (!code) {
    return authFailure(request, requestId);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return authFailure(request, requestId);
  }

  try {
    await completeProductAuthSession(supabase);
  } catch {
    return authFailure(request, requestId);
  }

  const destination = resolveSafeReturnUrl(
    request.url,
    request.nextUrl.searchParams.get('next'),
  );
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
