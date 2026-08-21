import 'server-only';

import {
  EgressPolicyError,
  resolveMcpEgressTarget,
} from './egress-policy.ts';
import {
  createPinnedMcpFetch,
} from './pinned-mcp-fetch.server.ts';
import {
  discoverConnectorOAuthMetadata,
  OAuthDiscoveryError,
  parseResourceMetadataUrlFromChallenge,
  type OAuthDiscoveryOptions,
  type OAuthDiscoveryMetadata,
} from './oauth-discovery.server.ts';
import {
  classifyConnectorAuth,
  type ConnectorAuthInspection,
  type ConnectorAuthProbe,
} from './auth-detection.ts';

const DETECTION_TIMEOUT_MS = 10_000;
const DETECTION_RESPONSE_BYTES = 64 * 1024;
const MCP_PROTOCOL_VERSION = '2025-06-18';

interface AuthDetectionOptions {
  allowLocalhost?: boolean;
  discoverOAuth?: OAuthMetadataResolver;
  probeMcp?: McpProbe;
}

type OAuthMetadataResolver = (
  endpointUrl: string,
  options: OAuthDiscoveryOptions,
) => Promise<OAuthDiscoveryMetadata>;

type McpProbe = (
  endpointUrl: string,
  options: { allowLocalhost: boolean },
) => Promise<ConnectorAuthProbe>;

export async function inspectConnectorAuth(
  endpointUrl: string,
  options: AuthDetectionOptions = {},
): Promise<ConnectorAuthInspection> {
  const allowLocalhost = options.allowLocalhost === true;
  const resolved = await resolveMcpEgressTarget(endpointUrl, { allowLocalhost });
  const canonicalEndpoint = resolved.url.toString();
  const discoverOAuth = options.discoverOAuth ?? discoverConnectorOAuthMetadata;
  const probeMcp = options.probeMcp ?? probeMcpEndpoint;

  let probe: ConnectorAuthProbe | undefined;
  try {
    probe = await probeMcp(canonicalEndpoint, { allowLocalhost });
  } catch (error) {
    if (error instanceof EgressPolicyError && error.code === 'FORBIDDEN_EGRESS_TARGET') {
      throw error;
    }
  }
  const publicDetection = classifyConnectorAuth({ probe });
  if (publicDetection.authType === 'none') {
    return { ...publicDetection, endpointUrl: canonicalEndpoint };
  }

  let oauthMetadata: OAuthDiscoveryMetadata | undefined;
  let oauthMetadataInvalid = false;
  try {
    oauthMetadata = await discoverOAuth(canonicalEndpoint, {
      allowLocalhost,
      fetchAuthChallenge: async () => probe?.wwwAuthenticate ?? null,
      protectedResourceMetadataUrl:
        parseResourceMetadataUrlFromChallenge(probe?.wwwAuthenticate) ?? undefined,
    });
  } catch (error) {
    if (error instanceof EgressPolicyError) throw error;
    oauthMetadataInvalid = error instanceof OAuthDiscoveryError
      ? error.code !== 'OAUTH_METADATA_UNAVAILABLE'
      : true;
  }

  if (oauthMetadata) {
    return {
      ...classifyConnectorAuth({
        oauthMetadataAvailable: true,
        oauthScopes: oauthMetadata.scopesSupported,
      }),
      endpointUrl: canonicalEndpoint,
    };
  }

  return {
    ...classifyConnectorAuth({ probe, oauthMetadataInvalid }),
    endpointUrl: canonicalEndpoint,
  };
}

async function probeMcpEndpoint(
  endpointUrl: string,
  options: { allowLocalhost: boolean },
): Promise<ConnectorAuthProbe> {
  const fetcher = createPinnedMcpFetch(endpointUrl, {
    acceptAuthChallenge: true,
    accessToken: null,
    allowLocalhost: options.allowLocalhost,
    maxRequestBytes: 16 * 1024,
    maxResponseBytes: DETECTION_RESPONSE_BYTES,
    timeoutMs: DETECTION_TIMEOUT_MS,
  });
  const response = await fetcher(endpointUrl, {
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
        clientInfo: { name: 'paradox-auth-detector', version: '1.0.0' },
        protocolVersion: MCP_PROTOCOL_VERSION,
      },
    }),
  });
  const body = await response.text().catch(() => '');
  let protocolError = false;
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    protocolError = Boolean(parsed && typeof parsed === 'object' && parsed.error);
  } catch {
    // Streamable HTTP responses may be SSE; status and auth headers remain
    // sufficient for classification when the body is not a JSON object.
  }
  return {
    protocolError,
    status: response.status,
    wwwAuthenticate: response.headers.get('www-authenticate') ?? undefined,
  };
}
