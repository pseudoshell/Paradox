/**
 * Browser page lifecycle tracker.
 * Detects when the user is reloading, closing, or navigating away from the page
 * so in-flight fetch/stream cancellations are handled cleanly without displaying
 * transient error messages or triggering dev error overlays.
 */

let isUnloading = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    isUnloading = true;
  });
  window.addEventListener('pagehide', () => {
    isUnloading = true;
  });
  // A page restored from the back/forward cache is alive again. Without this
  // the flag stayed set for the rest of the session, and every later stream
  // error was silently treated as "the page is going away".
  window.addEventListener('pageshow', () => {
    isUnloading = false;
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const isAbort =
      reason?.name === 'AbortError' ||
      reason?.message === 'Aborted' ||
      String(reason?.message || '').toLowerCase().includes('abort') ||
      String(reason?.message || '').toLowerCase().includes('the operation was aborted');
    if (isAbort) {
      // Abortions from navigation, stop buttons, or page unloads are normal control flow,
      // not unhandled application crashes. Prevent default so dev overlay or unhandled error monitors do not trip.
      event.preventDefault();
    }
  });
}

export function isPageUnloading(): boolean {
  return isUnloading;
}

