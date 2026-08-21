import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { getPublicSupabaseEnvironment } from '@/lib/supabase/env';
import { probeSupabaseConnectivity } from '@/lib/supabase/health';
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  evaluateCompositeHealthStatus,
  PROCESS_START_TIME,
  probeDatabaseReadiness,
  probeTriggerReadiness,
  type CompositeCloudHealthResult,
  type ServiceHealthResult,
  type TriggerHealthResult,
} from './health-check';

export type {
  CompositeCloudHealthResult,
  ServiceHealthResult,
  TriggerHealthResult,
};

export { probeDatabaseReadiness, probeTriggerReadiness };

/**
 * Executes a comprehensive readiness evaluation across all backing cloud services.
 */
export async function getCompositeCloudHealth(
  requestId?: string,
  options: {
    timeoutMs?: number;
  } = {},
): Promise<CompositeCloudHealthResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const adminClient = createSupabaseAdminClient();

  const [authHealth, databaseHealth] = await Promise.all([
    probeSupabaseConnectivity(getPublicSupabaseEnvironment(), { timeoutMs }),
    probeDatabaseReadiness({ client: adminClient, timeoutMs }),
  ]);

  const triggerHealth = probeTriggerReadiness();
  const status = evaluateCompositeHealthStatus(databaseHealth, authHealth, triggerHealth);

  return {
    requestId,
    services: {
      auth: authHealth,
      backgroundWorkers: triggerHealth,
      database: databaseHealth,
    },
    status,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - PROCESS_START_TIME) / 1000),
  };
}
