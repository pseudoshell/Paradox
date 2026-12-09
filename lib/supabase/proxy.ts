import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { hasSupabaseAuthCookie, isSameOriginRequest } from '@/lib/auth/http';
import { resolveRequestId } from '@/lib/observability/request-id';
import type { Database } from './database.types';
import { getPublicSupabaseEnvironment } from './env';

const PUBLIC_AUTH_PATHS = new Set([
  '/auth/connectors/callback',
  '/auth/product/callback',
  '/auth/product/confirm',
  '/auth/product/error',
  '/forgot-password',
  '/forgot-password/check-email',
  '/login',
  '/oauth/client-metadata',
  '/reset-password',
  '/signup',
  '/signup/check-email',
]);

const SHARE_PATH_PREFIX = '/share/';

const GUEST_ONLY_PATHS = new Set([
  '/forgot-password',
  '/forgot-password/check-email',
  '/login',
  '/signup',
  '/signup/check-email',
]);

function isSharePath(pathname: string): boolean {
  return pathname.startsWith(SHARE_PATH_PREFIX);
}

/**
 * A shared chat is a capability URL: it must not be indexed, must not leak the
 * token through the referrer of an outbound source link, and must never be
 * cached by a shared proxy.
 */
function applyShareHeaders(response: NextResponse, pathname: string): void {
  if (!isSharePath(pathname)) return;
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('Cache-Control', 'private, no-store');
}

function isBrowserPage(pathname: string): boolean {
  return !pathname.startsWith('/api/') && pathname !== '/oauth/client-metadata';
}

function redirectWithSessionCookies(
  request: NextRequest,
  sessionResponse: NextResponse,
  pathname: string,
  includeReturnPath = false,
  requestId?: string,
): NextResponse {
  const destination = request.nextUrl.clone();
  destination.pathname = pathname;
  destination.search = '';

  if (includeReturnPath) {
    destination.searchParams.set(
      'next',
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
  }

  const redirect = NextResponse.redirect(destination);
  sessionResponse.cookies.getAll().forEach((cookie) => {
    redirect.cookies.set(cookie);
  });
  for (const header of ['cache-control', 'expires', 'pragma']) {
    const value = sessionResponse.headers.get(header);
    if (value) {
      redirect.headers.set(header, value);
    }
  }
  redirect.headers.set('Cache-Control', 'private, no-store');
  if (requestId) {
    redirect.headers.set('x-request-id', requestId);
  }
  return redirect;
}

/**
 * Refreshes cookie-backed Auth sessions without turning the proxy into an
 * authorization layer. Requests without a product Auth cookie take the fast path.
 */
export async function updateSupabaseSession(
  request: NextRequest,
  extraRequestHeaders?: Record<string, string>,
): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;
  const requestId = resolveRequestId(request);

  // Reject cross-site state-changing API requests before they reach a route.
  // Internal cron/webhook routes authenticate with their own server secret and
  // are intentionally excluded from browser CSRF enforcement.
  if (
    pathname.startsWith('/api/')
    && !pathname.startsWith('/api/internal/')
    && request.method !== 'GET'
    && request.method !== 'HEAD'
    && request.method !== 'OPTIONS'
    && !isSameOriginRequest(request.url, request.headers.get('origin'))
  ) {
    return NextResponse.json(
      { code: 'FORBIDDEN', error: 'The request origin is not permitted.', retryable: false },
      { status: 403, headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId } },
    );
  }

  const publicAuthPath = PUBLIC_AUTH_PATHS.has(pathname) || isSharePath(pathname);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-request-id', requestId);
  for (const [name, value] of Object.entries(extraRequestHeaders ?? {})) {
    requestHeaders.set(name, value);
  }

  if (!hasSupabaseAuthCookie(request.cookies.getAll())) {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set('x-request-id', requestId);
    if (isBrowserPage(pathname) && !publicAuthPath) {
      return redirectWithSessionCookies(request, response, '/login', true, requestId);
    }
    applyShareHeaders(response, pathname);
    return response;
  }

  let response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('x-request-id', requestId);

  const { publishableKey, url } = getPublicSupabaseEnvironment();
  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request: { headers: requestHeaders } });
        response.headers.set('x-request-id', requestId);

        cookiesToSet.forEach(({ name, options, value }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  // Identity is verified here solely to trigger safe refresh and cookie rotation.
  // Product authorization remains in requireServerActorContext().
  const { data, error } = await supabase.auth.getClaims();
  const authenticated = !error && Boolean(data?.claims);

  if (!authenticated && isBrowserPage(pathname) && !publicAuthPath) {
    return redirectWithSessionCookies(request, response, '/login', true, requestId);
  }

  if (authenticated && GUEST_ONLY_PATHS.has(pathname)) {
    return redirectWithSessionCookies(request, response, '/chat', false, requestId);
  }

  applyShareHeaders(response, pathname);
  return response;
}

export { updateSupabaseSession as middleware };

