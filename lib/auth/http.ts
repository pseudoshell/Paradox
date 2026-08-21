const SUPABASE_AUTH_COOKIE_PATTERN =
  /^sb-[a-z0-9-]+-auth-token(?:\.\d+)?$/i;

export function hasSupabaseAuthCookie(
  cookies: ReadonlyArray<{ name: string }>,
): boolean {
  return cookies.some(({ name }) => SUPABASE_AUTH_COOKIE_PATTERN.test(name));
}

export function resolveSafeReturnUrl(
  requestUrl: string,
  candidate: string | null,
  fallbackPath = '/chat',
): URL {
  const origin = new URL(requestUrl).origin;

  if (
    !candidate ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\')
  ) {
    return new URL(fallbackPath, origin);
  }

  const resolved = new URL(candidate, origin);
  return resolved.origin === origin ? resolved : new URL(fallbackPath, origin);
}

export function resolveSafeReturnPath(
  candidate: string | null,
  fallbackPath = '/chat',
): string {
  const resolved = resolveSafeReturnUrl('https://paradox.invalid', candidate, fallbackPath);
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

export function isSameOriginRequest(
  requestUrl: string,
  originHeader: string | null,
): boolean {
  if (!originHeader) {
    return false;
  }

  try {
    return new URL(originHeader).origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}
