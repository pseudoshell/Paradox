/**
 * Single source of truth for restoring the trailing user message of an in-flight turn.
 *
 * Context: while a generation is streaming, the optimistic user message lives in `sessionStorage`
 * under `paradox:active-turn-user-message:<chatId>`. Two independent code paths restore it after a
 * mid-stream page refresh — the Redis auto-resume hook and the cloud history loader — and they race:
 * each guards on a different condition, so both could append and produce a duplicated query pill.
 *
 * `reconcileActiveUserMessage` is the shared, idempotent decision those paths now defer to. It is
 * pure, returns the *same array reference* when no change is needed (so React bails out of the
 * re-render), and scans backwards only as far as the last user message.
 */

/** Minimal structural shape required to compare a candidate against a message list. */
export interface ActiveTurnUserCandidate {
  id?: string | number;
  role?: string;
  content?: string;
  position?: number;
}

export function activeTurnUserMessageKey(chatId: string): string {
  return `paradox:active-turn-user-message:${chatId}`;
}

function normalizeContent(message: ActiveTurnUserCandidate | null | undefined): string {
  return typeof message?.content === 'string' ? message.content.trim() : '';
}

/**
 * True when `existing` is the same logical user message as `candidate`.
 *
 * Identity is matched two ways because the two id spaces never overlap across a refresh:
 *   - exact id  -> both copies came from the same source (e.g. both restored from sessionStorage)
 *   - role+text -> the optimistic copy (`Date.now()` id) vs. the persisted copy (UUID id)
 */
export function isEquivalentActiveUserMessage(
  candidate: ActiveTurnUserCandidate | null | undefined,
  existing: ActiveTurnUserCandidate | null | undefined,
): boolean {
  if (!candidate || !existing) return false;
  if (existing.role !== 'user' || candidate.role !== 'user') return false;

  if (candidate.id !== undefined && existing.id !== undefined) {
    if (String(candidate.id) === String(existing.id)) return true;
  }

  const candidateContent = normalizeContent(candidate);
  if (candidateContent.length === 0) return false;

  return candidateContent === normalizeContent(existing);
}

/**
 * Decides whether `candidate` is already represented in `list`.
 *
 * Comparing only the tail is NOT sufficient. A turn reservation writes the user message *and* an
 * empty `streaming` assistant placeholder in a single transaction, so the cloud page for an
 * in-flight turn is `[user, assistant-placeholder]` — the tail is the assistant, not the user. A
 * tail-only check therefore reports "absent" and re-appends the pill after the assistant, which is
 * exactly how the query pill came out duplicated.
 *
 * So we resolve the last *user* message and compare against that, then apply a position guard: the
 * active turn's pill carries the position computed at submit time, so an identical-looking earlier
 * question sitting at a strictly older position is a genuinely new turn and must still be appended.
 */
function isActiveUserMessagePresent<T extends ActiveTurnUserCandidate>(
  list: T[],
  candidate: T,
): boolean {
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const message = list[index];
    if (message.role !== 'user') continue;
    if (!isEquivalentActiveUserMessage(candidate, message)) return false;

    // Same text. Only treat it as the same turn when the positions cannot describe an older turn.
    if (
      typeof candidate.position === 'number' &&
      typeof message.position === 'number' &&
      message.position < candidate.position - 1
    ) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Returns `list` with `candidate` appended exactly once, or the original reference when the active
 * turn's user message is already present. Safe to call from every restore path and every ordering.
 */
export function reconcileActiveUserMessage<T extends ActiveTurnUserCandidate>(
  list: T[],
  candidate: T | null | undefined,
): T[] {
  // Only a user message is ever a "query pill". Anything else (a stray assistant row, a
  // malformed payload) is left to the caller's own append logic rather than injected here.
  if (!candidate || candidate.role !== 'user') return list;
  if (isActiveUserMessagePresent(list, candidate)) return list;
  return [...list, candidate];
}

/**
 * Reads the persisted optimistic user message for an in-flight turn.
 * Returns null outside the browser, when no turn is active, or on malformed payloads.
 */
export function readStoredActiveTurnUserMessage<T extends ActiveTurnUserCandidate>(
  chatId: string | null | undefined,
): T | null {
  if (!chatId || typeof window === 'undefined') return null;

  const raw = window.sessionStorage.getItem(activeTurnUserMessageKey(chatId));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Strict: the payload must positively identify as a user message. Previously this accepted
    // any object with content, which could surface a role-less row in the timeline.
    if (parsed.role !== 'user') return null;
    return parsed as T;
  } catch {
    return null;
  }
}
