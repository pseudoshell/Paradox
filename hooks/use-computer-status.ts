'use client';

import { useCallback, useEffect, useState } from 'react';
import { getActiveUserId } from '@/lib/auth/client-storage';

export interface ComputerAccountMachine {
  id: string;
  name: string;
  state: string;
  template: string;
}

export interface ComputerStatusCredential {
  createdAt: string;
  hint: string | null;
  id: string;
  label: string;
  scopes: string[];
}

export interface ComputerAccountStatus {
  connected?: boolean;
  credential?: ComputerStatusCredential | null;
  error?: string;
  machines?: ComputerAccountMachine[];
  maxMachines?: number | null;
}

/**
 * How long a status answer is trusted. Opening settings, wandering through the
 * other tabs and coming back is one visit, not four checks; a machine does not
 * change state in that time, and the Check button is there when it might have.
 */
const CACHE_TTL_MS = 5 * 60_000;

const cache = new Map<string, { at: number; value: ComputerAccountStatus }>();

export function useComputerStatus() {
  // One workspace per signed-in person, so the answer is cached under the user
  // rather than the credential: it stays valid across a connect, a replace, or
  // a list that has not caught up yet.
  const cacheKey = getActiveUserId() ?? 'current';
  const [status, setStatus] = useState<ComputerAccountStatus | null>(() => (
    cache.get(cacheKey)?.value ?? null
  ));
  const [isChecking, setIsChecking] = useState(false);

  const load = useCallback(async (options: { force?: boolean } = {}) => {
    const cached = cache.get(cacheKey);
    if (!options.force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setStatus(cached.value);
      return;
    }
    setIsChecking(true);
    try {
      const response = await fetch('/api/computer/status', { cache: 'no-store' });
      const value = (await response.json()) as ComputerAccountStatus;
      cache.set(cacheKey, { at: Date.now(), value });
      setStatus(value);
    } catch {
      setStatus({ error: 'Status check unavailable' });
    } finally {
      setIsChecking(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(() => load({ force: true }), [load]);

  const forget = useCallback(() => {
    cache.delete(cacheKey);
    setStatus(null);
  }, [cacheKey]);

  return { forget, isChecking, refresh, status };
}
