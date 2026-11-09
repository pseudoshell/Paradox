/**
 * Stops a turn whose reader has gone away.
 *
 * A chat turn keeps generating for as long as the model and its tools need,
 * and the resumable stream exists so a reload can reattach to it. That design
 * has a hole: a closed tab, a navigation or a dead network also ends the read
 * with nobody coming back, and the turn would keep calling the model — every
 * step re-sends the transcript — until the turn's own budget stops it. Stop
 * pressed by a reader already aborts the turn; this covers the reader who left
 * without pressing it.
 *
 * The window is a grace period, not a delay: a reader that comes back inside
 * it cancels the pending stop, so a reload keeps its answer.
 */

/** How long a stream may generate with no reader before it stops itself. */
export const STREAM_ABANDON_GRACE_MS = 60_000;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref: () => void }).unref();
  }
}

export interface StreamAbandonSchedule {
  /** Identifies the stream in this process. */
  key: string;
  /** Aborts only if the turn is still running when the grace period ends. */
  isStillGenerating: () => boolean;
  onAbandon: () => void;
  graceMs?: number;
}

/**
 * Arms the stop. Calling it again for the same key restarts the window, so a
 * stream that flaps open twice does not stop early.
 */
export function scheduleStreamAbandon({
  key,
  isStillGenerating,
  onAbandon,
  graceMs = STREAM_ABANDON_GRACE_MS,
}: StreamAbandonSchedule): void {
  cancelStreamAbandon(key);
  const timer = setTimeout(() => {
    timers.delete(key);
    if (!isStillGenerating()) return;
    onAbandon();
  }, graceMs);
  unrefTimer(timer);
  timers.set(key, timer);
}

/** Disarms the stop. Safe to call for a stream that never armed one. */
export function cancelStreamAbandon(key: string): void {
  const timer = timers.get(key);
  if (!timer) return;
  clearTimeout(timer);
  timers.delete(key);
}

export function hasPendingStreamAbandon(key: string): boolean {
  return timers.has(key);
}
