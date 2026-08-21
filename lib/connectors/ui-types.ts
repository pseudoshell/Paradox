export type IntegrationStatus =
  | 'connected'
  | 'disconnected'
  | 'error'
  | 'expired'
  | 'unreachable';

export interface MCPToolInfo {
  description: string;
  inputSchema: Record<string, unknown>;
  name: string;
  namespacedName?: string;
}

export interface MCPIntegration {
  accessToken?: string;
  authType: 'apiKey' | 'none' | 'oauth';
  cachedTools: MCPToolInfo[];
  connectionMode: 'auto' | 'direct' | 'proxy';
  createdAt?: number;
  expiresAt?: number;
  id: string;
  isEnabled: boolean;
  lastToolSync?: number;
  name: string;
  refreshToken?: string;
  scope?: string;
  status: IntegrationStatus;
  url: string;
}
