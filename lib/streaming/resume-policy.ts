/**
 * How hard a reader's client should try to reattach to a running turn.
 *
 * A resume failure is usually a dropped connection, not a dead stream, so it is
 * worth a few bounded retries from the last sequence the client applied. The
 * policy lives here, apart from the hook, so the numbers are testable and the
 * hook only has to follow it.
 */

/** Attempts per mount, first try included. */
export const RESUME_MAX_ATTEMPTS = 4;

/**
 * How long a reattached stream may go without a single frame before it is
 * treated as a dead socket. The server pings every 15s while it is alive, so
 * silence this long means the connection is not carrying anything.
 */
export const RESUME_SILENCE_LIMIT_MS = 45_000;

const BASE_DELAY_MS = 750;
const MAX_DELAY_MS = 8_000;

/** Exponential backoff, capped: 750ms, 1.5s, 3s, 6s… */
export function resumeRetryDelayMs(attempt: number): number {
  const step = Math.max(0, Math.floor(attempt));
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** step);
}

/**
 * True for the failures a reconnect can fix — a fetch that never landed, a
 * socket that closed mid-read — and false for the ones it cannot: our own
 * abort, a protocol mismatch, or a stream that reported an error.
 */
export function isRetryableResumeFailure(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true;

  const name = (error as { name?: unknown })?.name;
  if (name === 'AbortError') return false;

  const message = String((error as { message?: unknown })?.message ?? '');
  return /network|failed to fetch|load failed|terminated|socket|econn|other side closed|timeout|dropped|disconnected/i.test(message);
}
