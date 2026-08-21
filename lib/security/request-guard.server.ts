import 'server-only';

import { NextResponse } from 'next/server';
import { requireServerActorContext } from '@/lib/auth/server';
import { isSameOriginRequest } from '@/lib/auth/http';
import { ForbiddenError, type ActorContext } from '@/lib/auth/context';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { buildRateLimitHeaders } from './rate-limit-headers';
import { checkRateLimit, RateLimitUnavailableError } from './rate-limit';
import {
  logRequestSecurityDenial,
  logRequestSecurityEvent,
  readTrustedClientIp,
} from './request-audit.server';
import { resolveRequestId } from '@/lib/observability/request-id';
import type { RateLimitCheckResult, RateLimitWindow } from './types';

export interface RequestSecurityPolicy {
  bucketPrefix: string;
  maxHits: number;
  windowType: RateLimitWindow;
  requireSameOrigin?: boolean;
}

export interface RequestSecurityResult {
  context: ActorContext;
  rateLimit: RateLimitCheckResult;
  requestId: string;
}

/**
 * Applies the server-side security layer after the edge session refresh.
 * Identity and workspace are always derived from the verified Supabase session;
 * no client-supplied workspace header participates in authorization or limits.
 */
export async function enforceRequestSecurity(
  request: Request,
  policy: RequestSecurityPolicy,
): Promise<NextResponse | RequestSecurityResult> {
  const requestId = resolveRequestId(request);

  if (
    policy.requireSameOrigin !== false
    && isStateChangingMethod(request.method)
    && !isSameOriginRequest(request.url, request.headers.get('origin'))
  ) {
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
      { code: 'FORBIDDEN', error: 'The request origin is not permitted.', retryable: false },
      { status: 403, headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId } },
    );
  }

  let context: ActorContext;
  try {
    context = await requireServerActorContext();
  } catch (error) {
    // Existing route error mappers retain their stable 401/403 contract.
    if (error instanceof UnauthenticatedError || error instanceof ForbiddenError) {
      return NextResponse.json(
        { code: error.code, error: error.message, retryable: false },
        { status: error.status, headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId } },
      );
    }
    throw error;
  }

  const clientIp = readTrustedClientIp(request);
  const bucketKey = `${policy.bucketPrefix}:actor:${context.actorId}:ip:${clientIp}`;
  let rateLimit: RateLimitCheckResult;
  try {
    rateLimit = await checkRateLimit(
      context.workspaceId,
      bucketKey,
      policy.windowType,
      policy.maxHits,
    );
  } catch (error) {
    if (!(error instanceof RateLimitUnavailableError)) throw error;
    return NextResponse.json(
      { code: error.code, error: error.message, retryable: error.retryable },
      { status: error.status, headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId } },
    );
  }

  const headers = buildRateLimitHeaders(rateLimit);
  if (!rateLimit.allowed) {
    await logRequestSecurityEvent(request, context, {
      details: {
        bucket: policy.bucketPrefix,
        outcome: 'denied',
      },
      eventType: 'security.rate_limited',
    });
    return NextResponse.json(
      {
        code: 'RATE_LIMITED',
        error: 'Too many requests. Try again later.',
        retryable: true,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      },
      { status: 429, headers: { ...headers, 'Cache-Control': 'no-store', 'x-request-id': requestId } },
    );
  }

  return { context, rateLimit, requestId };
}


function isStateChangingMethod(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
}
