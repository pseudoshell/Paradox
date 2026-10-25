const SAFE_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Resolves a model-authored link into an href that is safe to render.
 *
 * Generative UI components receive their props as raw strings parsed out of
 * assistant output, so a `link="javascript:..."` attribute would otherwise
 * reach an anchor untouched. Only absolute http(s) URLs are returned; every
 * other value (script schemes, data URLs, malformed or relative input) falls
 * back to a placeholder, which keeps the control rendered but inert.
 */
export function safeExternalHref(
  value: string | null | undefined,
  fallback = '#',
): string {
  if (typeof value !== 'string') return fallback;

  const candidate = value.trim();
  if (!candidate) return fallback;

  try {
    const { protocol } = new URL(candidate);
    return SAFE_PROTOCOLS.has(protocol) ? candidate : fallback;
  } catch {
    return fallback;
  }
}
