import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { buildRateLimitHeaders } from './rate-limit-headers';
import { checkRateLimit } from './rate-limit';
import { validateSameOrigin } from './same-origin';
import type { RateLimitWindow } from './types';

export { validateSameOrigin };

export interface RouteSecurityPolicy {
  bucketPrefix: string;
  maxHits: number;
  requireSameOrigin?: boolean;
  windowType: RateLimitWindow;
}

const ROUTE_POLICIES: Record<string, RouteSecurityPolicy> = {
  '/api/chat': {
    bucketPrefix: 'api.chat',
    maxHits: 60, // 60 requests per minute
    requireSameOrigin: true,
    windowType: '1m',
  },
  '/api/credentials': {
    bucketPrefix: 'api.credentials',
    maxHits: 30, // 30 requests per minute
    requireSameOrigin: true,
    windowType: '1m',
  },
  '/api/connectors': {
    bucketPrefix: 'api.connectors',
    maxHits: 60,
    windowType: '1m',
  },
  '/api/files': {
    bucketPrefix: 'api.files',
    maxHits: 100, // 100 requests per minute
    requireSameOrigin: true,
    windowType: '1m',
  },
  '/api/runs': {
    bucketPrefix: 'api.runs',
    maxHits: 120, // 120 requests per minute
    requireSameOrigin: true,
    windowType: '1m',
  },
};

/**
 * Enforces rate limiting and same-origin protections for protected API route paths.
 */
export async function applySecurityMiddleware(req: NextRequest): Promise<NextResponse | null> {
  const { pathname } = req.nextUrl;

  // Match route security policy
  let policy: RouteSecurityPolicy | undefined;
  for (const [routePath, routePolicy] of Object.entries(ROUTE_POLICIES)) {
    if (pathname.startsWith(routePath)) {
      policy = routePolicy;
      break;
    }
  }

  if (!policy) {
    return null; // Route has no special rate limit policy, continue downstream
  }

  // 1. Same-Origin Check
  if (policy.requireSameOrigin && !validateSameOrigin(req)) {
    return new NextResponse(
      JSON.stringify({ error: 'CSRF Forbidden: Cross-origin request rejected.' }),
      {
        headers: { 'Content-Type': 'application/json' },
        status: 403,
      },
    );
  }

  // This legacy helper is not the authorization boundary. Route handlers use
  // request-guard.server.ts, which derives the workspace from verified Auth
  // identity. Never trust a browser-supplied workspace header here.
  const clientIdentifier = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()
    || req.headers.get('x-real-ip')
    || 'unknown';

  const bucketKey = `${policy.bucketPrefix}:${clientIdentifier}`;

  // 3. Evaluate Rate Limit
  const result = await checkRateLimit(
    clientIdentifier,
    bucketKey,
    policy.windowType,
    policy.maxHits,
  );

  const headers = buildRateLimitHeaders(result);

  if (!result.allowed) {
    return new NextResponse(
      JSON.stringify({
        error: 'Too Many Requests: Rate limit exceeded.',
        retryAfterSeconds: result.retryAfterSeconds,
      }),
      {
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        status: 429,
      },
    );
  }

  return null;
}
