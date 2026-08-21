import { createSupabaseAdminClient } from '../supabase/admin.ts';
import { buildRateLimitHeaders } from './rate-limit-headers.ts';
import {
  calculateWindowStartMs,
  parseRateLimitWindowMs,
  RateLimitUnavailableError,
  type RateLimitCheckResult,
  type RateLimitWindow,
} from './types.ts';

export { buildRateLimitHeaders, RateLimitUnavailableError };


/**
 * Checks and increments rate limit counter for a given workspace and bucket key.
 * Enforcement uses the atomic PostgreSQL RPC `check_and_increment_rate_limit`.
 * A database failure is fail-closed: process-local counters cannot provide a
 * reliable limit across server instances and must never silently weaken it.
 */
export async function checkRateLimit(
  workspaceId: string,
  bucketKey: string,
  windowType: RateLimitWindow,
  maxHits: number,
  nowMs: number = Date.now(),
): Promise<RateLimitCheckResult> {
  const windowDurationMs = parseRateLimitWindowMs(windowType);
  const windowStartMs = calculateWindowStartMs(nowMs, windowDurationMs);
  const resetAtMs = windowStartMs + windowDurationMs;
  const windowStartIso = new Date(windowStartMs).toISOString();

  try {
    const adminClient = createSupabaseAdminClient();
    const { data, error } = await adminClient.rpc('check_and_increment_rate_limit', {
      target_bucket_key: bucketKey,
      target_max_hits: maxHits,
      target_window_start: windowStartIso,
      target_workspace_id: workspaceId,
    });

    if (error || !data || !Array.isArray(data) || data.length === 0) {
      throw new RateLimitUnavailableError();
    }

    const row = data[0];
    const currentHits = Number(row.current_hits);
    if (!Number.isInteger(currentHits) || currentHits < 1) {
      throw new RateLimitUnavailableError();
    }
    const allowed = row.allowed === true;
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

    return {
      allowed,
      currentHits,
      maxHits,
      resetAtMs,
      retryAfterSeconds,
    };
  } catch (err) {
    if (err instanceof RateLimitUnavailableError) {
      throw err;
    }
    console.error('[RateLimit] Database RPC unavailable; refusing the request:', err);
    throw new RateLimitUnavailableError();
  }
}
