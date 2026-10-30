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
  authType: 'apiKey' | 'none' | 'oauth';
  cachedTools: MCPToolInfo[];
  /**
   * Catalog slug the installation was created from (`linear`, `notion`, or
   * `custom_<id>` for user-defined servers). Catalog branding is keyed on this,
   * not on `id`, which is the per-installation UUID.
   */
  catalogId?: string;
  connectionMode: 'auto' | 'direct' | 'proxy';
  createdAt?: number;
  expiresAt?: number;
  id: string;
  isEnabled: boolean;
  lastToolSync?: number;
  name: string;
  scope?: string;
  status: IntegrationStatus;
  url: string;
}
