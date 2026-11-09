import { z } from 'zod';
import { EgressPolicyError, validateMcpEndpointUrl } from './egress-policy.ts';
import {
  fetchPinnedJson,
  type PinnedJsonFetchOptions,
  type PinnedJsonResponse,
} from './pinned-json-fetch.server.ts';
import { createPinnedMcpFetch } from './pinned-mcp-fetch.server.ts';

const MAX_AUTHORIZATION_SERVERS = 5;
const MAX_SCOPES = 64;
const MAX_CHALLENGE_BYTES = 16 * 1024;
const MCP_PROTOCOL_VERSION = '2025-06-18';
const httpsUrlSchema = z.string().url().max(2048);
const stringListSchema = z.array(z.string().trim().min(1).max(160)).max(MAX_SCOPES);

export interface OAuthDiscoveryMetadata {
  authorizationEndpoint: string;
  authorizationServer: string;
  clientIdMetadataDocumentSupported: boolean;
  codeChallengeMethodsSupported: string[];
  grantTypesSupported: string[];
  registrationEndpoint: string | null;
  resource: string;
  responseTypesSupported: string[];
  scopesSupported: string[];
  tokenEndpoint: string;
}

export interface OAuthDiscoveryOptions extends PinnedJsonFetchOptions {
  fetchAuthChallenge?: (
    resource: string,
    options: PinnedJsonFetchOptions,
  ) => Promise<string | null>;
  fetchJson?: (
    url: string,
    options: PinnedJsonFetchOptions,
  ) => Promise<PinnedJsonResponse>;
  protectedResourceMetadataUrl?: string;
}

export class OAuthDiscoveryError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthDiscoveryError';
    this.code = code;
    this.retryable = retryable;
  }
}

export async function discoverConnectorOAuthMetadata(
  endpointUrl: string,
  options: OAuthDiscoveryOptions = {},
): Promise<OAuthDiscoveryMetadata> {
  const resource = validateMcpEndpointUrl(endpointUrl, {
    allowLocalhost: options.allowLocalhost,
  }).toString();
  const fetchJson = options.fetchJson ?? fetchPinnedJson;
  const requestOptions = outboundOptions(options);
  let protectedResource: Awaited<
    ReturnType<typeof discoverProtectedResourceMetadata>
  >;
  try {
    protectedResource = await discoverProtectedResourceMetadata(
      resource,
      fetchJson,
      requestOptions,
      options.allowLocalhost,
      options.protectedResourceMetadataUrl,
    );
  } catch (error) {
    if (
      options.protectedResourceMetadataUrl
      || !(error instanceof OAuthDiscoveryError)
      || error.code !== 'OAUTH_METADATA_UNAVAILABLE'
    ) throw error;

    const fetchAuthChallenge = options.fetchAuthChallenge ?? fetchMcpAuthChallenge;
    let challenge: string | null = null;
    try {
      challenge = await fetchAuthChallenge(resource, requestOptions);
    } catch (challengeError) {
      if (isForbiddenEgress(challengeError)) throw challengeError;
    }
    const metadataUrl = parseResourceMetadataUrlFromChallenge(challenge);
    if (!metadataUrl) throw error;
    protectedResource = await discoverProtectedResourceMetadata(
      resource,
      fetchJson,
      requestOptions,
      options.allowLocalhost,
      metadataUrl,
    );
  }

  for (const authorizationServer of protectedResource.authorizationServers) {
    for (const metadataUrl of buildAuthorizationServerMetadataUrls(authorizationServer)) {
      try {
        const response = await fetchJson(metadataUrl, requestOptions);
        return parseAuthorizationServerMetadata(
          response.body,
          authorizationServer,
          resource,
          protectedResource.scopesSupported,
          options.allowLocalhost,
        );
      } catch (error) {
        if (isForbiddenEgress(error)) throw error;
      }
    }
  }

  throw new OAuthDiscoveryError(
    'OAUTH_METADATA_UNAVAILABLE',
    'The connector OAuth metadata is unavailable.',
    true,
  );
}

export function buildProtectedResourceMetadataUrls(resource: string): string[] {
  const url = new URL(resource);
  const resourcePath = url.pathname.replace(/\/+$/, '');
  const pathCandidate = new URL(
    `/.well-known/oauth-protected-resource${resourcePath}`,
    url.origin,
  );
  pathCandidate.search = url.search;
  const endpointCandidate = new URL(
    `${resourcePath}/.well-known/oauth-protected-resource`,
    url.origin,
  );
  endpointCandidate.search = url.search;
  const rootCandidate = new URL('/.well-known/oauth-protected-resource', url.origin);
  return unique([
    pathCandidate.toString(),
    endpointCandidate.toString(),
    rootCandidate.toString(),
  ]);
}

export function buildAuthorizationServerMetadataUrls(issuer: string): string[] {
  const url = new URL(issuer);
  const issuerPath = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
  return unique([
    new URL(`/.well-known/oauth-authorization-server${issuerPath}`, url.origin).toString(),
    new URL(`/.well-known/openid-configuration${issuerPath}`, url.origin).toString(),
    new URL(`${issuerPath}/.well-known/openid-configuration`, url.origin).toString(),
  ]);
}

export function parseResourceMetadataUrlFromChallenge(
  challenge: string | null | undefined,
): string | null {
  if (
    !challenge
    || challenge.length > MAX_CHALLENGE_BYTES
    || /[\r\n\u0000]/.test(challenge)
    || !/\bBearer\b/i.test(challenge)
  ) return null;
  const match = /\bresource_metadata\s*=\s*(?:"([^"\\]{1,2048})"|([^",\s][^,\s]{0,2047}))/i
    .exec(challenge);
  const value = match?.[1] ?? match?.[2] ?? null;
  return value && !/["\\]/.test(value) ? value : null;
}

async function discoverProtectedResourceMetadata(
  resource: string,
  fetchJson: NonNullable<OAuthDiscoveryOptions['fetchJson']>,
  options: PinnedJsonFetchOptions,
  allowLocalhost = false,
  explicitMetadataUrl?: string,
) {
  const metadataUrls = explicitMetadataUrl
    ? [validateMcpEndpointUrl(explicitMetadataUrl, { allowLocalhost }).toString()]
    : buildProtectedResourceMetadataUrls(resource);
  for (const url of metadataUrls) {
    try {
      const response = await fetchJson(url, options);
      return parseProtectedResourceMetadata(response.body, resource, allowLocalhost);
    } catch (error) {
      if (isForbiddenEgress(error)) throw error;
      if (
        error instanceof OAuthDiscoveryError
        && error.code === 'INVALID_PROTECTED_RESOURCE_METADATA'
      ) {
        throw error;
      }
    }
  }
  throw new OAuthDiscoveryError(
    'OAUTH_METADATA_UNAVAILABLE',
    'The connector OAuth metadata is unavailable.',
    true,
  );
}

async function fetchMcpAuthChallenge(
  resource: string,
  options: PinnedJsonFetchOptions,
): Promise<string | null> {
  const fetcher = createPinnedMcpFetch(resource, {
    acceptAuthChallenge: true,
    accessToken: null,
    allowLocalhost: options.allowLocalhost,
    lookup: options.lookup,
    maxRequestBytes: 16 * 1024,
    maxResponseBytes: 64 * 1024,
    timeoutMs: options.timeoutMs,
  });
  const response = await fetcher(resource, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: 1,
      jsonrpc: '2.0',
      method: 'initialize',
      params: {
        capabilities: {},
        clientInfo: { name: 'paradox-oauth-discovery', version: '1.0.0' },
        protocolVersion: MCP_PROTOCOL_VERSION,
      },
    }),
  });
  if (response.status !== 401 && response.status !== 403) return null;
  return response.headers.get('www-authenticate');
}

function parseProtectedResourceMetadata(
  value: unknown,
  resource: string,
  allowLocalhost = false,
) {
  try {
    const parsed = z.object({
      authorization_servers: z
        .array(httpsUrlSchema)
        .min(1)
        .max(MAX_AUTHORIZATION_SERVERS),
      resource: z.string().url().max(2048),
      scopes_supported: stringListSchema.optional(),
    }).passthrough().parse(value);
    if (new URL(parsed.resource).toString() !== resource) throw new Error();
    const authorizationServers = unique(parsed.authorization_servers).map((url) =>
      validateMcpEndpointUrl(url, { allowLocalhost }).toString());
    if (authorizationServers.length === 0) throw new Error();
    return {
      authorizationServers,
      scopesSupported: unique(parsed.scopes_supported ?? []),
    };
  } catch {
    throw new OAuthDiscoveryError(
      'INVALID_PROTECTED_RESOURCE_METADATA',
      'The connector protected-resource metadata is invalid.',
    );
  }
}

function isForbiddenEgress(error: unknown): boolean {
  return error instanceof EgressPolicyError
    && error.code === 'FORBIDDEN_EGRESS_TARGET';
}

function parseAuthorizationServerMetadata(
  value: unknown,
  authorizationServer: string,
  resource: string,
  resourceScopes: string[],
  allowLocalhost = false,
): OAuthDiscoveryMetadata {
  const parsed = z.object({
    authorization_endpoint: httpsUrlSchema,
    client_id_metadata_document_supported: z.boolean().optional(),
    code_challenge_methods_supported: stringListSchema.optional(),
    grant_types_supported: stringListSchema.optional(),
    issuer: z.string().url().max(2048),
    registration_endpoint: httpsUrlSchema.optional(),
    response_types_supported: stringListSchema.optional(),
    scopes_supported: stringListSchema.optional(),
    token_endpoint: httpsUrlSchema,
  }).passthrough().parse(value);
  const issuerUrl = new URL(parsed.issuer).toString().replace(/\/+$/, '');
  const authServerUrl = new URL(authorizationServer).toString().replace(/\/+$/, '');
  if (issuerUrl !== authServerUrl) throw new Error();

  const codeChallengeMethods = unique(parsed.code_challenge_methods_supported ?? []);
  const grantTypes = unique(parsed.grant_types_supported ?? ['authorization_code']);
  const responseTypes = unique(parsed.response_types_supported ?? ['code']);
  if (
    !codeChallengeMethods.includes('S256')
    || !grantTypes.includes('authorization_code')
    || !responseTypes.includes('code')
  ) {
    throw new Error();
  }

  const serverScopes = unique(parsed.scopes_supported ?? []);
  const scopesSupported = resourceScopes.length > 0 && serverScopes.length > 0
    ? resourceScopes.filter((scope) => serverScopes.includes(scope))
    : resourceScopes.length > 0
      ? resourceScopes
      : serverScopes;

  return {
    authorizationEndpoint: validateMcpEndpointUrl(parsed.authorization_endpoint, {
      allowLocalhost,
    }).toString(),
    authorizationServer,
    clientIdMetadataDocumentSupported:
      parsed.client_id_metadata_document_supported === true,
    codeChallengeMethodsSupported: codeChallengeMethods,
    grantTypesSupported: grantTypes,
    registrationEndpoint: parsed.registration_endpoint
      ? validateMcpEndpointUrl(parsed.registration_endpoint, { allowLocalhost }).toString()
      : null,
    resource,
    responseTypesSupported: responseTypes,
    scopesSupported,
    tokenEndpoint: validateMcpEndpointUrl(parsed.token_endpoint, {
      allowLocalhost,
    }).toString(),
  };
}

function outboundOptions(options: OAuthDiscoveryOptions): PinnedJsonFetchOptions {
  return {
    allowLocalhost: options.allowLocalhost,
    lookup: options.lookup,
    maxBytes: options.maxBytes,
    maxRedirects: options.maxRedirects,
    requestTarget: options.requestTarget,
    timeoutMs: options.timeoutMs,
  };
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}
