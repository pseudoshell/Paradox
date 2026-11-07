import 'server-only';

import { MIN_FILE_INPUT_BALANCE_USD, allowsFileInputs } from './pdf-inputs';

/**
 * OpenRouter charges file input differently from text and images: a request
 * carrying a PDF is refused outright until the account holds at least half a
 * dollar of balance, whatever the model costs. A free stealth model therefore
 * accepts images and rejects PDFs, and the refusal arrives as a failed stream
 * rather than as a capability the model does not have.
 *
 * Reading the balance first turns that into an answer the caller can act on:
 * send the file when it will be accepted, and say what to do when it will not.
 */
/** How long a balance reading is trusted, so a burst of turns reads it once. */
export const BALANCE_CACHE_MS = 5 * 60 * 1000;

const CREDITS_ENDPOINT = 'https://openrouter.ai/api/v1/credits';

export interface OpenRouterBalance {
  /** Credits minus usage, in dollars. Null when it could not be read. */
  balanceUsd: number | null;
}

type FetchLike = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  json: () => Promise<unknown>;
}>;

/** Reads the account balance behind a key. Never throws: null means unknown. */
export async function readOpenRouterBalance(
  apiKey: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<number | null> {
  try {
    const response = await fetchImpl(CREDITS_ENDPOINT, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const body = await response.json() as { data?: { total_credits?: unknown; total_usage?: unknown } };
    const credits = body?.data?.total_credits;
    const usage = body?.data?.total_usage;
    if (typeof credits !== 'number' || typeof usage !== 'number') return null;
    return credits - usage;
  } catch {
    return null;
  }
}

const cache = new Map<string, { readAt: number; balanceUsd: number | null }>();

export async function openRouterFileInputsAllowed(
  apiKey: string,
  now: number = Date.now(),
): Promise<boolean> {
  const cached = cache.get(apiKey);
  if (cached && now - cached.readAt < BALANCE_CACHE_MS) {
    return allowsFileInputs(cached.balanceUsd);
  }
  const balanceUsd = await readOpenRouterBalance(apiKey);
  cache.set(apiKey, { readAt: now, balanceUsd });
  return allowsFileInputs(balanceUsd);
}

export function clearOpenRouterBalanceCache(): void {
  cache.clear();
}
