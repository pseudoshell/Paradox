import 'server-only';

const FALLBACK_ORIGIN = 'http://localhost:3000';

/**
 * The canonical origin every link the product hands out should use.
 *
 * A deployment can be reached through several hosts — the production domain, a
 * preview URL, a tunnel — so the origin a request arrived on is not a reliable
 * description of where the app lives. `PARADOX_PUBLIC_ORIGIN` states it once;
 * the request origin is only the fallback for local development.
 */
export function resolvePublicOrigin(requestOrigin?: string | null): string {
  const configured = process.env.PARADOX_PUBLIC_ORIGIN?.trim();
  if (configured) {
    const parsed = parseOrigin(configured);
    if (parsed) return parsed;
  }

  if (requestOrigin) {
    const parsed = parseOrigin(requestOrigin);
    if (parsed) return parsed;
  }

  return FALLBACK_ORIGIN;
}

function parseOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.origin;
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return url.origin;
    }
    return null;
  } catch {
    return null;
  }
}
