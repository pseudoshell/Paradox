import { createHmac, randomBytes } from 'node:crypto';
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

const DEFAULT_SECRET = 'paradox_oauth_state_signing_secret_default_key_2026';

function getSigningSecret(): string {
  return process.env.PARADOX_OAUTH_SIGNING_SECRET || process.env.AUTH_SECRET || DEFAULT_SECRET;
}

export function encodeOAuthState(
  params: CreateOAuthStateParams,
  secret = getSigningSecret(),
): string {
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
  const signature = createHmac('sha256', secret).update(dataB64).digest('base64url');

  return `${dataB64}.${signature}`;
}

export function decodeOAuthState(
  stateToken: string,
  secret = getSigningSecret(),
): OAuthStatePayload {
  if (!stateToken || typeof stateToken !== 'string') {
    throw new OAuthStateError('INVALID_STATE_TOKEN', 'OAuth state token must be a non-empty string.');
  }

  const parts = stateToken.split('.');
  if (parts.length !== 2) {
    throw new OAuthStateError('MALFORMED_STATE_TOKEN', 'OAuth state token structure is malformed.');
  }

  const [dataB64, signature] = parts;
  const expectedSig = createHmac('sha256', secret).update(dataB64).digest('base64url');

  if (signature !== expectedSig) {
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
