import { z } from 'zod';
import { EgressPolicyError, validateMcpEndpointUrl } from './egress-policy.ts';
import type { OAuthDiscoveryMetadata } from './oauth-discovery.server.ts';
import type { OAuthTokenEndpointAuthMethod } from './oauth-transaction.ts';
import {
  postPinnedJson,
  type PinnedJsonFetchOptions,
  type PinnedJsonResponse,
} from './pinned-json-fetch.server.ts';

const clientRegistrationSchema = z.object({
  client_id: z.string().trim().min(1).max(1024),
  client_secret: z.string().min(1).max(8192).optional(),
  registration_access_token: z.string().min(1).max(32768).optional(),
  registration_client_uri: z.string().max(2048).optional(),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_basic', 'client_secret_post'])
    .optional(),
}).passthrough();

export interface OAuthClientRegistration {
  clientId: string;
  clientSecret: string | null;
  registrationAccessToken: string | null;
  registrationClientUri: string | null;
  tokenEndpointAuthMethod: OAuthTokenEndpointAuthMethod;
}

export interface OAuthRegistrationOptions extends PinnedJsonFetchOptions {
  postJson?: (
    url: string,
    body: unknown,
    options: PinnedJsonFetchOptions,
  ) => Promise<PinnedJsonResponse>;
}

export class OAuthRegistrationError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'OAuthRegistrationError';
    this.code = code;
    this.retryable = retryable;
  }
}

/** RFC 7591 fallback for servers that do not support a pre-registered client or CIMD. */
export async function registerDynamicOAuthClient(
  metadata: OAuthDiscoveryMetadata,
  redirectUri: string,
  options: OAuthRegistrationOptions = {},
): Promise<OAuthClientRegistration> {
  if (!metadata.registrationEndpoint) {
    throw new OAuthRegistrationError(
      'OAUTH_CLIENT_REGISTRATION_UNAVAILABLE',
      'The authorization server does not support dynamic client registration.',
    );
  }

  try {
    const response = await (options.postJson ?? postPinnedJson)(
      metadata.registrationEndpoint,
      {
        client_name: 'Paradox',
        grant_types: ['authorization_code'],
        redirect_uris: [redirectUri],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      outboundOptions(options),
    );
    const parsed = clientRegistrationSchema.parse(response.body);
    const tokenEndpointAuthMethod = parsed.token_endpoint_auth_method
      ?? (parsed.client_secret ? 'client_secret_basic' : 'none');
    if (tokenEndpointAuthMethod !== 'none' && !parsed.client_secret) {
      throw new Error();
    }
    if (parsed.registration_access_token && !parsed.registration_client_uri) {
      throw new Error();
    }
    let registrationClientUri: string | null = null;
    if (parsed.registration_client_uri) {
      const resolvedUri = new URL(parsed.registration_client_uri, metadata.registrationEndpoint).toString();
      registrationClientUri = validateMcpEndpointUrl(resolvedUri, {
        allowLocalhost: options.allowLocalhost,
      }).toString();
    }

    return {
      clientId: parsed.client_id,
      clientSecret: parsed.client_secret ?? null,
      registrationAccessToken: parsed.registration_access_token ?? null,
      registrationClientUri,
      tokenEndpointAuthMethod,
    };
  } catch (error) {
    if (error instanceof OAuthRegistrationError) throw error;
    if (error instanceof EgressPolicyError) {
      throw new OAuthRegistrationError(
        error.code,
        'The OAuth client registration endpoint is unavailable.',
        ['EGRESS_DNS_UNAVAILABLE', 'EGRESS_TIMEOUT', 'EGRESS_UNAVAILABLE',
          'EGRESS_UPSTREAM_REJECTED'].includes(error.code),
      );
    }
    throw new OAuthRegistrationError(
      'OAUTH_CLIENT_REGISTRATION_FAILED',
      'The OAuth client could not be registered.',
    );
  }
}

function outboundOptions(options: OAuthRegistrationOptions): PinnedJsonFetchOptions {
  return {
    allowLocalhost: options.allowLocalhost,
    lookup: options.lookup,
    maxBytes: options.maxBytes,
    maxRedirects: 0,
    requestTarget: options.requestTarget,
    timeoutMs: options.timeoutMs,
  };
}
