import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

const MAX_AUTHORIZATION_HEADER_LENGTH = 512;

/**
 * Constant-time comparison of the request's Authorization header against the
 * expected `Bearer <secret>` value. Returns false when either side is absent
 * so unauthenticated callers fail closed without leaking validity timing.
 */
export function isAuthorizedBearerRequest(
  request: Request,
  secret: string | null | undefined,
): boolean {
  if (!secret) return false;

  const authorization = request.headers.get('authorization') ?? '';
  if (authorization.length > MAX_AUTHORIZATION_HEADER_LENGTH) {
    return false;
  }

  return timingSafeEqual(
    digest(authorization),
    digest(`Bearer ${secret}`),
  );
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}
