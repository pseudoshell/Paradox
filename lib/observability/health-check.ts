import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types.ts';
import { type PublicSupabaseEnvironment } from '../supabase/env.ts';
import { probeSupabaseConnectivity, type SupabaseConnectivityResult } from '../supabase/health.ts';
import { assertTriggerSecretKey } from '../trigger/config.ts';

export const DEFAULT_PROBE_TIMEOUT_MS = 3_000;
export const PROCESS_START_TIME = Date.now();

export interface ServiceHealthResult {
  latencyMs: number;
  reachable: boolean;
}

export interface TriggerHealthResult extends ServiceHealthResult {
  configured: boolean;
}

export interface CompositeCloudHealthResult {
  requestId?: string;
  services: {
    auth: SupabaseConnectivityResult;
    backgroundWorkers: TriggerHealthResult;
    database: ServiceHealthResult;
  };
  status: 'degraded' | 'ok' | 'unavailable';
  timestamp: string;
  uptimeSeconds: number;
}

/**
 * Probes authoritative PostgreSQL database pool connectivity with a minimal bounded query.
 */
export async function probeDatabaseReadiness(
  options: {
    client?: SupabaseClient<Database>;
    now?: () => number;
    timeoutMs?: number;
  } = {},
): Promise<ServiceHealthResult> {
  const now = options.now ?? performance.now.bind(performance);
  const startedAt = now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;

  try {
    if (!options.client) {
      return {
        latencyMs: 0,
        reachable: false,
      };
    }
    const abortSignal = AbortSignal.timeout(timeoutMs);

    const { error } = await options.client
      .from('workspaces')
      .select('id')
      .limit(1)
      .abortSignal(abortSignal);

    return {
      latencyMs: Math.max(0, Math.round(now() - startedAt)),
      reachable: !error,
    };
  } catch {
    return {
      latencyMs: Math.max(0, Math.round(now() - startedAt)),
      reachable: false,
    };
  }
}

/**
 * Probes Trigger.dev background worker credential and connectivity configuration.
 */
export function probeTriggerReadiness(): TriggerHealthResult {
  try {
    assertTriggerSecretKey(process.env.TRIGGER_SECRET_KEY);
    return {
      configured: true,
      latencyMs: 0,
      reachable: true,
    };
  } catch {
    return {
      configured: false,
      latencyMs: 0,
      reachable: false,
    };
  }
}

/**
 * Evaluates composite health from individual service probe results.
 */
export function evaluateCompositeHealthStatus(
  databaseHealth: ServiceHealthResult,
  authHealth: SupabaseConnectivityResult,
  triggerHealth: TriggerHealthResult,
): CompositeCloudHealthResult['status'] {
  if (!databaseHealth.reachable) {
    return 'unavailable';
  }
  if (!authHealth.reachable || (!triggerHealth.reachable && triggerHealth.configured)) {
    return 'degraded';
  }
  return 'ok';
}

