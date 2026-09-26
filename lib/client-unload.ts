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

