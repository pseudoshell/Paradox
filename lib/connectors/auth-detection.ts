export type ConnectorAuthType = 'api-key' | 'none' | 'oauth';

export type ConnectorAuthDetectionType = ConnectorAuthType | 'unknown';

export type ConnectorAuthDetectionReason =
  | 'oauth-metadata'
  | 'public-mcp'
  | 'bearer-challenge'
  | 'invalid-oauth-metadata'
  | 'unsupported-response'
  | 'unavailable';

export interface ConnectorAuthProbe {
  protocolError?: boolean;
  status: number;
  wwwAuthenticate?: string;
}

export interface ConnectorAuthDetection {
  authType: ConnectorAuthDetectionType;
  confidence: 'high' | 'medium' | 'low';
  reason: ConnectorAuthDetectionReason;
  scopes: string[];
}

export interface ConnectorAuthInspection extends ConnectorAuthDetection {
  endpointUrl: string;
}

export function classifyConnectorAuth(input: {
  oauthScopes?: string[];
  probe?: ConnectorAuthProbe;
  oauthMetadataAvailable?: boolean;
  oauthMetadataInvalid?: boolean;
}): ConnectorAuthDetection {
  if (input.oauthMetadataAvailable) {
    return {
      authType: 'oauth',
      confidence: 'high',
      reason: 'oauth-metadata',
      scopes: uniqueScopes(input.oauthScopes),
    };
  }

  if (input.oauthMetadataInvalid) {
    return {
      authType: 'unknown',
      confidence: 'low',
      reason: 'invalid-oauth-metadata',
      scopes: [],
    };
  }

  const status = input.probe?.status ?? 0;
  if (status >= 200 && status < 300 && input.probe?.protocolError !== true) {
    return {
      authType: 'none',
      confidence: 'high',
      reason: 'public-mcp',
      scopes: [],
    };
  }

  if (status === 401 || status === 403) {
    return {
      authType: 'api-key',
      confidence: input.probe?.wwwAuthenticate ? 'medium' : 'low',
      reason: 'bearer-challenge',
      scopes: [],
    };
  }

  if (status > 0) {
    return {
      authType: 'unknown',
      confidence: 'low',
      reason: 'unsupported-response',
      scopes: [],
    };
  }

  return {
    authType: 'unknown',
    confidence: 'low',
    reason: 'unavailable',
    scopes: [],
  };
}

function uniqueScopes(scopes: string[] | undefined): string[] {
  return Array.from(new Set(
    (scopes ?? []).filter((scope) => typeof scope === 'string' && scope.length > 0),
  ));
}
