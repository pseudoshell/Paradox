/**
 * A chat that only exists in the browser is a trap: every later call for its id
 * comes back as CHAT_NOT_FOUND, so a transient create failure turns into a
 * conversation that silently cannot save. Retry the failures worth retrying and
 * let the rest surface to the caller.
 */
export function isRetryableChatRequestError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { retryable, status } = error as { retryable?: unknown; status?: unknown };
  if (retryable === true) return true;
  if (typeof status !== 'number') return false;
  return status === 0 || status === 429 || status >= 500;
}

export async function withChatCreateRetry<T>(create: () => Promise<T>): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (!isRetryableChatRequestError(error)) throw error;
    return create();
  }
}
