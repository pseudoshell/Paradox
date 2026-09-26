import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ProductId } from '../cloud/ids.ts';

export class OAuthStateError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OAuthStateError';
    this.code = code;
  }
}

export interface OAuthStatePayload {
  actorId: ProductId;
  catalogId: string;
  codeVerifier: string;
  expiresAt: number;
  nonce: string;
  workspaceId: ProductId;
}

export interface CreateOAuthStateParams {
  actorId: ProductId;
  catalogId: string;
  codeVerifier: string;
  ttlMs?: number;
  workspaceId: ProductId;
}

function getSigningSecret(): string {
  const secret = process.env.PARADOX_OAUTH_SIGNING_SECRET || process.env.AUTH_SECRET;
  if (!secret) {
    throw new OAuthStateError(
      'MISSING_SIGNING_SECRET',
      'OAuth signing secret is not configured in the environment.',
    );
  }
  return secret;
}

export function encodeOAuthState(
  params: CreateOAuthStateParams,
  secret?: string,
): string {
  const resolvedSecret = secret || getSigningSecret();
  const ttlMs = params.ttlMs ?? 15 * 60 * 1000;
  const payload: OAuthStatePayload = {
    actorId: params.actorId,
    catalogId: params.catalogId,
    codeVerifier: params.codeVerifier,
    expiresAt: Date.now() + ttlMs,
    nonce: randomBytes(16).toString('hex'),
    workspaceId: params.workspaceId,
  };

  const jsonStr = JSON.stringify(payload);
  const dataB64 = Buffer.from(jsonStr).toString('base64url');
  const signature = createHmac('sha256', resolvedSecret).update(dataB64).digest('base64url');

  return `${dataB64}.${signature}`;
}

export function decodeOAuthState(
  stateToken: string,
  secret?: string,
): OAuthStatePayload {
  const resolvedSecret = secret || getSigningSecret();

  if (!stateToken || typeof stateToken !== 'string') {
    throw new OAuthStateError('INVALID_STATE_TOKEN', 'OAuth state token must be a non-empty string.');
  }

  const parts = stateToken.split('.');
  if (parts.length !== 2) {
    throw new OAuthStateError('MALFORMED_STATE_TOKEN', 'OAuth state token structure is malformed.');
  }

  const [dataB64, signature] = parts;
  const expectedSig = createHmac('sha256', resolvedSecret).update(dataB64).digest('base64url');

  const sigBuffer = Buffer.from(signature, 'utf8');
  const expectedBuffer = Buffer.from(expectedSig, 'utf8');

  if (
    sigBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(sigBuffer, expectedBuffer)
  ) {
    throw new OAuthStateError('STATE_SIGNATURE_MISMATCH', 'OAuth state token signature is invalid.');
  }

  let payload: OAuthStatePayload;
  try {
    const jsonStr = Buffer.from(dataB64, 'base64url').toString('utf8');
    payload = JSON.parse(jsonStr);
  } catch {
    throw new OAuthStateError('MALFORMED_STATE_PAYLOAD', 'OAuth state payload cannot be decoded.');
  }

  if (Date.now() > payload.expiresAt) {
    throw new OAuthStateError('STATE_EXPIRED', 'OAuth state token has expired.');
  }

  return payload;
}
