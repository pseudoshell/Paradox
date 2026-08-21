import type { PublicSupabaseEnvironment } from './env';

const DEFAULT_TIMEOUT_MS = 3_000;

export interface SupabaseConnectivityResult {
  latencyMs: number;
  reachable: boolean;
}

interface ProbeOptions {
  fetchImplementation?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

/**
 * Probes Supabase Auth without reading product data or using elevated credentials.
 */
export async function probeSupabaseConnectivity(
  environment: PublicSupabaseEnvironment,
  options: ProbeOptions = {},
): Promise<SupabaseConnectivityResult> {
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const now = options.now ?? performance.now.bind(performance);
  const startedAt = now();

  try {
    const response = await fetchImplementation(`${environment.url}/auth/v1/health`, {
      cache: 'no-store',
      headers: {
        apikey: environment.publishableKey,
      },
      method: 'GET',
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    return {
      latencyMs: Math.max(0, Math.round(now() - startedAt)),
      reachable: response.ok,
    };
  } catch {
    return {
      latencyMs: Math.max(0, Math.round(now() - startedAt)),
      reachable: false,
    };
  }
}
