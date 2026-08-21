import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';

const CALLBACK_PATH = '/auth/connectors/callback';
const STATE_BYTES = 32;
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const productIdSchema = z.string().uuid();

export type OAuthTokenEndpointAuthMethod =
  | 'client_secret_basic'
  | 'client_secret_post'
  | 'none';

export class OAuthTransactionError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthTransactionError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface BeginOAuthTransactionInput {
  authorizationEndpoint: string;
  authorizationServer: string;
  clientId: string;
  clientSecret: string | null;
  installationId: ProductId;
  registrationAccessToken: string | null;
  registrationClientUri: string | null;
  redirectUri: string;
  resource: string;
  scopes: string[];
  tokenEndpoint: string;
  tokenEndpointAuthMethod: OAuthTokenEndpointAuthMethod;
}

export interface OAuthAuthorizationStart {
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAt: string;
  installationId: ProductId;
  redirectUri: string;
  state: string;
  transactionId: ProductId;
}

export interface ConsumedOAuthTransaction {
  authorizationEndpoint: string;
  authorizationServer: string;
  clientId: string;
  clientSecret: string | null;
  codeVerifier: string;
  installationId: ProductId;
  registrationAccessToken: string | null;
  registrationClientUri: string | null;
  redirectUri: string;
  resource: string;
  scopes: string[];
  tokenEndpoint: string;
  tokenEndpointAuthMethod: OAuthTokenEndpointAuthMethod;
  transactionId: ProductId;
}

export function createOpaqueOAuthState(): string {
  return randomBytes(STATE_BYTES).toString('base64url');
}

export function hashOAuthState(state: unknown): string {
  if (typeof state !== 'string' || !STATE_PATTERN.test(state)) {
    throw new OAuthTransactionError(
      'INVALID_OAUTH_STATE',
      'The OAuth state is invalid.',
    );
  }
  return createHash('sha256').update(state, 'ascii').digest('hex');
}

export function parseOAuthInstallationId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new OAuthTransactionError(
      'INVALID_OAUTH_INSTALLATION',
      'The connector installation is invalid.',
    );
  }
}

export function parseOAuthRedirectUri(
  value: unknown,
  allowLocalhost = false,
): string {
  try {
    if (typeof value !== 'string' || value.length > 2048) throw new Error();
    const url = new URL(value);
    const isLoopback =
      url.hostname === 'localhost'
      || url.hostname === '127.0.0.1'
      || url.hostname === '[::1]';
    if (
      url.username
      || url.password
      || url.hash
      || url.search
      || url.pathname !== CALLBACK_PATH
      || (url.protocol !== 'https:' && !(allowLocalhost && isLoopback && url.protocol === 'http:'))
    ) {
      throw new Error();
    }
    return url.toString();
  } catch {
    throw new OAuthTransactionError(
      'INVALID_OAUTH_REDIRECT',
      'The OAuth redirect URI is invalid.',
    );
  }
}
