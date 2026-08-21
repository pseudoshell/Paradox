import { z } from 'zod';
import type { OAuthDiscoveryMetadata } from './oauth-discovery.server.ts';
import type { OAuthClientRegistration } from './oauth-registration.server.ts';

const CALLBACK_PATH = '/auth/connectors/callback';
const CLIENT_METADATA_PATH = '/oauth/client-metadata';
const MAX_PRE_REGISTERED_CLIENTS = 32;
const preRegisteredClientSchema = z.object({
  clientId: z.string().trim().min(1).max(1024),
  clientSecret: z.string().min(1).max(8192).optional(),
  tokenEndpointAuthMethod: z
    .enum(['none', 'client_secret_basic', 'client_secret_post'])
    .default('none'),
}).strict();

export interface OAuthClientEnvironment {
  PARADOX_OAUTH_PRE_REGISTERED_CLIENTS?: string;
  PARADOX_PUBLIC_ORIGIN?: string;
}

export interface OAuthClientRuntimeConfig {
  canonicalOrigin: string;
  clientMetadataUrl: string | null;
  preRegisteredClients: ReadonlyMap<string, OAuthClientRegistration>;
  redirectUri: string;
}

export interface OAuthClientMetadataDocument {
  client_id: string;
  client_name: 'Paradox';
  client_uri: string;
  grant_types: ['authorization_code'];
  redirect_uris: [string];
  response_types: ['code'];
  token_endpoint_auth_method: 'none';
}

export class OAuthClientConfigurationError extends Error {
  readonly code = 'OAUTH_CLIENT_CONFIGURATION_UNAVAILABLE';
  readonly retryable = false;

  constructor() {
    super('OAuth client configuration is unavailable.');
    this.name = 'OAuthClientConfigurationError';
  }
}

export function allowsDevelopmentOAuthLoopback(
  nodeEnvironment: string | undefined,
): boolean {
  return nodeEnvironment === 'development';
}

export function parseOAuthClientRuntimeConfig(
  environment: OAuthClientEnvironment,
  allowLocalhost = false,
): OAuthClientRuntimeConfig {
  try {
    const canonicalOrigin = parseCanonicalOrigin(
      environment.PARADOX_PUBLIC_ORIGIN,
      allowLocalhost,
    );
    const redirectUri = new URL(CALLBACK_PATH, canonicalOrigin).toString();
    const clientMetadataUrl = canonicalOrigin.startsWith('https://')
      ? new URL(CLIENT_METADATA_PATH, canonicalOrigin).toString()
      : null;
    const preRegisteredClients = parsePreRegisteredClients(
      environment.PARADOX_OAUTH_PRE_REGISTERED_CLIENTS,
      allowLocalhost,
    );
    return {
      canonicalOrigin,
      clientMetadataUrl,
      preRegisteredClients,
      redirectUri,
    };
  } catch {
    throw new OAuthClientConfigurationError();
  }
}

export function buildOAuthClientMetadataDocument(
  config: OAuthClientRuntimeConfig,
): OAuthClientMetadataDocument | null {
  if (!config.clientMetadataUrl) return null;
  return {
    client_id: config.clientMetadataUrl,
    client_name: 'Paradox',
    client_uri: config.canonicalOrigin,
    grant_types: ['authorization_code'],
    redirect_uris: [config.redirectUri],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

export function resolveConfiguredOAuthClient(
  metadata: OAuthDiscoveryMetadata,
  config: OAuthClientRuntimeConfig,
): OAuthClientRegistration | null {
  const preRegistered = config.preRegisteredClients.get(
    metadata.authorizationServer,
  );
  if (preRegistered) return preRegistered;
  if (
    metadata.clientIdMetadataDocumentSupported
    && config.clientMetadataUrl
  ) {
    return {
      clientId: config.clientMetadataUrl,
      clientSecret: null,
      registrationAccessToken: null,
      registrationClientUri: null,
      tokenEndpointAuthMethod: 'none',
    };
  }
  return null;
}

function parseCanonicalOrigin(
  value: string | undefined,
  allowLocalhost: boolean,
): string {
  if (!value || value.length > 512 || value !== value.trim()) throw new Error();
  const url = new URL(value);
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username
    || url.password
    || url.search
    || url.hash
    || url.pathname !== '/'
    || (url.protocol !== 'https:'
      && !(allowLocalhost && isLoopback && url.protocol === 'http:'))
  ) {
    throw new Error();
  }
  return url.origin;
}

function parsePreRegisteredClients(
  serialized: string | undefined,
  allowLocalhost: boolean,
): ReadonlyMap<string, OAuthClientRegistration> {
  if (!serialized) return new Map();
  if (serialized.length > 131_072) throw new Error();
  const value: unknown = JSON.parse(serialized);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_PRE_REGISTERED_CLIENTS) {
    throw new Error();
  }

  const clients = new Map<string, OAuthClientRegistration>();
  for (const [authorizationServer, rawClient] of entries) {
    const normalizedServer = normalizeAuthorizationServer(
      authorizationServer,
      allowLocalhost,
    );
    if (normalizedServer !== authorizationServer || clients.has(normalizedServer)) {
      throw new Error();
    }
    const client = preRegisteredClientSchema.parse(rawClient);
    const usesSecret = client.tokenEndpointAuthMethod !== 'none';
    if (usesSecret !== !!client.clientSecret) throw new Error();
    clients.set(normalizedServer, {
      clientId: client.clientId,
      clientSecret: client.clientSecret ?? null,
      registrationAccessToken: null,
      registrationClientUri: null,
      tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
    });
  }
  return clients;
}

function normalizeAuthorizationServer(value: string, allowLocalhost: boolean) {
  if (!value || value.length > 2048 || value !== value.trim()) throw new Error();
  const url = new URL(value);
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username
    || url.password
    || url.search
    || url.hash
    || (url.protocol !== 'https:'
      && !(allowLocalhost && isLoopback && url.protocol === 'http:'))
  ) {
    throw new Error();
  }
  return url.toString();
}
