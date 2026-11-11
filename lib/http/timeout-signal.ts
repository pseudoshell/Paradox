/**
 * One provider request's deadline: its own timeout, or the turn's abort signal
 * if the reader stopped the turn first. Whichever fires, the request stops.
 */
export function createTimeoutSignal(ms: number, signal?: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const stop = () => {
    clearTimeout(timer);
    controller.abort();
  };
  if (signal) {
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  }
  controller.signal.addEventListener('abort', () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }, { once: true });
  return controller.signal;
}
