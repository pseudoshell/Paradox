import type { RateLimitCheckResult } from './types.ts';

/**
 * Helper formatting standard HTTP rate limit headers.
 */
export function buildRateLimitHeaders(result: RateLimitCheckResult): Record<string, string> {
  const remaining = Math.max(0, result.maxHits - result.currentHits);
  const resetTimestampSeconds = Math.ceil(result.resetAtMs / 1000);

  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.maxHits),
    'X-RateLimit-Remaining': String(remaining),
    'X-RateLimit-Reset': String(resetTimestampSeconds),
  };

  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }

  return headers;
}
