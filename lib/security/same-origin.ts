export interface SimpleRequest {
  headers: {
    get(name: string): string | null;
  };
  method: string;
}

/**
 * Validates request origin against request host header to prevent CSRF cross-origin state mutations.
 */
export function validateSameOrigin(req: SimpleRequest): boolean {
  // GET and HEAD requests do not mutate server state
  if (req.method === 'GET' || req.method === 'HEAD') {
    return true;
  }

  const origin = req.headers.get('origin');
  if (!origin) {
    // If no origin header, inspect referer header fallback
    const referer = req.headers.get('referer');
    if (!referer) return true;
    try {
      const refererUrl = new URL(referer);
      const host = req.headers.get('host');
      return refererUrl.host === host;
    } catch {
      return false;
    }
  }

  try {
    const originUrl = new URL(origin);
    const host = req.headers.get('host');
    return originUrl.host === host;
  } catch {
    return false;
  }
}
