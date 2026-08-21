export const UNAUTHENTICATED_CODE = 'UNAUTHENTICATED' as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface ClaimsResult {
  data: { claims: unknown } | null;
  error: unknown | null;
}

export interface VerifiedClaimsSource {
  getClaims(): Promise<ClaimsResult>;
}

export interface VerifiedIdentity {
  assuranceLevel: 'aal1' | 'aal2';
  authUserId: string;
  sessionId: string;
}

export class UnauthenticatedError extends Error {
  readonly code = UNAUTHENTICATED_CODE;
  readonly retryable = false;
  readonly status = 401;

  constructor() {
    super('Authentication is required.');
    this.name = 'UnauthenticatedError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/**
 * Resolves identity exclusively from a cryptographically verified Supabase JWT.
 * User-controlled metadata is intentionally ignored.
 */
export async function requireVerifiedIdentity(
  source: VerifiedClaimsSource,
): Promise<VerifiedIdentity> {
  let result: ClaimsResult;

  try {
    result = await source.getClaims();
  } catch {
    throw new UnauthenticatedError();
  }

  const claims = result.data?.claims;
  if (
    result.error ||
    !isRecord(claims) ||
    claims.role !== 'authenticated' ||
    claims.is_anonymous === true ||
    !isUuid(claims.sub) ||
    !isUuid(claims.session_id) ||
    (claims.aal !== 'aal1' && claims.aal !== 'aal2')
  ) {
    throw new UnauthenticatedError();
  }

  return {
    assuranceLevel: claims.aal,
    authUserId: claims.sub,
    sessionId: claims.session_id,
  };
}
