import { z } from 'zod';
import { EgressPolicyError } from './egress-policy.ts';
import {
  postPinnedForm,
  type PinnedJsonFetchOptions,
  type PinnedJsonResponse,
} from './pinned-json-fetch.server.ts';
import type { ConsumedOAuthTransaction } from './oauth-transaction.ts';

const MAX_TOKEN_BYTES = 65_536;
const codeSchema = z.string().min(1).max(8192);
const tokenResponseSchema = z.object({
  access_token: z.string().min(1).max(MAX_TOKEN_BYTES),
  expires_in: z.number().int().positive().max(315_360_000).optional(),
  refresh_token: z.string().min(1).max(MAX_TOKEN_BYTES).optional(),
  scope: z.string().max(10_303).optional(),
  token_type: z.string().trim().transform((value) => value.toLowerCase()),
}).passthrough();
const oauthErrorSchema = z.object({
  error: z.string().min(1).max(120),
}).passthrough();

export interface OAuthTokenSet {
  accessToken: string;
  accessTokenExpiresAt: string | null;
  grantedScopes: string[];
  refreshToken: string | null;
}

export interface OAuthTokenExchangeOptions extends PinnedJsonFetchOptions {
  postForm?: (
    url: string,
    body: URLSearchParams,
    options: PinnedJsonFetchOptions & { authorization?: string },
  ) => Promise<PinnedJsonResponse>;
}

export interface OAuthRefreshGrant {
  clientId: string;
  clientSecret: string | null;
  grantedScopes: string[];
  refreshToken: string;
  resource: string;
  tokenEndpoint: string;
  tokenEndpointAuthMethod: ConsumedOAuthTransaction['tokenEndpointAuthMethod'];
}

export class OAuthTokenExchangeError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthTokenExchangeError';
    this.code = code;
    this.retryable = retryable;
  }
}

export async function exchangeOAuthAuthorizationCode(
  transaction: ConsumedOAuthTransaction,
  code: unknown,
  options: OAuthTokenExchangeOptions = {},
): Promise<OAuthTokenSet> {
  let parsedCode: string;
  try {
    parsedCode = codeSchema.parse(code);
  } catch {
    throw new OAuthTokenExchangeError(
      'INVALID_OAUTH_CODE',
      'The OAuth authorization code is invalid.',
    );
  }

  const body = new URLSearchParams({
    code: parsedCode,
    code_verifier: transaction.codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: transaction.redirectUri,
    resource: transaction.resource,
  });
  let authorization: string | undefined;
  if (transaction.tokenEndpointAuthMethod === 'none') {
    body.set('client_id', transaction.clientId);
  } else if (transaction.tokenEndpointAuthMethod === 'client_secret_post') {
    if (!transaction.clientSecret) throw missingClientSecret();
    body.set('client_id', transaction.clientId);
    body.set('client_secret', transaction.clientSecret);
  } else {
    if (!transaction.clientSecret) throw missingClientSecret();
    authorization = buildClientSecretBasic(
      transaction.clientId,
      transaction.clientSecret,
    );
  }

  return requestTokenSet(
    transaction.tokenEndpoint,
    body,
    authorization,
    transaction.scopes,
    options,
  );
}

export async function refreshOAuthAccessToken(
  grant: OAuthRefreshGrant,
  options: OAuthTokenExchangeOptions = {},
): Promise<OAuthTokenSet> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: grant.refreshToken,
    resource: grant.resource,
  });
  let authorization: string | undefined;
  if (grant.tokenEndpointAuthMethod === 'none') {
    body.set('client_id', grant.clientId);
  } else if (grant.tokenEndpointAuthMethod === 'client_secret_post') {
    if (!grant.clientSecret) throw missingClientSecret();
    body.set('client_id', grant.clientId);
    body.set('client_secret', grant.clientSecret);
  } else {
    if (!grant.clientSecret) throw missingClientSecret();
    authorization = buildClientSecretBasic(grant.clientId, grant.clientSecret);
  }
  return requestTokenSet(
    grant.tokenEndpoint,
    body,
    authorization,
    grant.grantedScopes,
    options,
  );
}

async function requestTokenSet(
  tokenEndpoint: string,
  body: URLSearchParams,
  authorization: string | undefined,
  fallbackScopes: string[],
  options: OAuthTokenExchangeOptions,
): Promise<OAuthTokenSet> {
  let response: PinnedJsonResponse;
  try {
    response = await (options.postForm ?? postPinnedForm)(tokenEndpoint, body, {
      allowLocalhost: options.allowLocalhost,
      authorization,
      lookup: options.lookup,
      maxBytes: options.maxBytes ?? 256 * 1024,
      maxRedirects: 0,
      requestTarget: options.requestTarget,
      timeoutMs: options.timeoutMs ?? 10_000,
    });
  } catch (error) {
    if (error instanceof EgressPolicyError) {
      throw new OAuthTokenExchangeError(
        error.code,
        'The OAuth token endpoint is unavailable.',
        ['EGRESS_DNS_UNAVAILABLE', 'EGRESS_TIMEOUT', 'EGRESS_UNAVAILABLE']
          .includes(error.code),
      );
    }
    throw new OAuthTokenExchangeError(
      'OAUTH_TOKEN_EXCHANGE_UNAVAILABLE',
      'The OAuth token endpoint is unavailable.',
      true,
    );
  }

  if (response.status < 200 || response.status >= 300) {
    const oauthError = oauthErrorSchema.safeParse(response.body);
    throw new OAuthTokenExchangeError(
      oauthError.success
        ? `OAUTH_PROVIDER_${normalizeErrorCode(oauthError.data.error)}`
        : 'OAUTH_TOKEN_EXCHANGE_REJECTED',
      'The authorization server rejected the token exchange.',
      response.status === 429 || response.status >= 500,
    );
  }

  try {
    const parsed = tokenResponseSchema.parse(response.body);
    if (parsed.token_type !== 'bearer') throw new Error();
    return {
      accessToken: parsed.access_token,
      accessTokenExpiresAt: parsed.expires_in
        ? new Date(Date.now() + parsed.expires_in * 1000).toISOString()
        : null,
      grantedScopes: parseScopes(parsed.scope, fallbackScopes),
      refreshToken: parsed.refresh_token ?? null,
    };
  } catch {
    throw new OAuthTokenExchangeError(
      'INVALID_OAUTH_TOKEN_RESPONSE',
      'The OAuth token response is invalid.',
    );
  }
}

function buildClientSecretBasic(clientId: string, clientSecret: string): string {
  const encode = (value: string) => new URLSearchParams({ value })
    .toString()
    .slice('value='.length);
  return `Basic ${Buffer.from(`${encode(clientId)}:${encode(clientSecret)}`, 'utf8').toString('base64')}`;
}

function parseScopes(value: string | undefined, fallback: string[]): string[] {
  if (value === undefined) return fallback;
  const scopes = Array.from(new Set(value.split(/\s+/u).filter(Boolean)));
  if (scopes.length > 64 || scopes.some((scope) => scope.length > 160)) {
    throw new Error();
  }
  return scopes;
}

function missingClientSecret() {
  return new OAuthTokenExchangeError(
    'OAUTH_CLIENT_SECRET_UNAVAILABLE',
    'The OAuth client credential is unavailable.',
  );
}

function normalizeErrorCode(value: string): string {
  const normalized = value.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return normalized.slice(0, 80) || 'ERROR';
}
