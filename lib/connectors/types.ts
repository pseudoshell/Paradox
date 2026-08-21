import type { ProductId } from '@/lib/cloud/ids';

export type ConnectorType =
  | 'api_key_service'
  | 'builtin_tool'
  | 'mcp_server'
  | 'oauth_service';

export type ConnectorStatus =
  | 'active'
  | 'deprecated'
  | 'error'
  | 'inactive';

export type ConnectorInstallationStatus =
  | 'active'
  | 'authorizing'
  | 'degraded'
  | 'disabled'
  | 'failed'
  | 'pending'
  | 'reauth_required'
  | 'revoked'
  | 'revoking';

export type McpTransportType = 'sse' | 'stdio';

export interface McpServerConfig {
  apiKeyHeader?: string;
  serverUrl: string;
  timeoutMs: number;
  transport: McpTransportType;
}

export type ConnectorConfiguration = Record<string, unknown>;

export interface ConnectorCatalogRecord {
  allowedCapabilities: string[];
  authType: 'api-key' | 'none' | 'oauth';
  category: string;
  configVersion: number;
  defaultEndpointUrl: string;
  defaultScopes: string[];
  description: string;
  displayName: string;
  enabled: boolean;
  id: string;
  updatedAt: string;
}

export type ConnectorCatalogItem = ConnectorCatalogRecord;

export interface ConnectorCatalogPage {
  items: ConnectorCatalogRecord[];
  nextId: string | null;
}

export interface ConnectorInstallationCursor {
  id: ProductId;
  updatedAt: string;
}

export interface ConnectorInstallationRecord {
  authType: 'api-key' | 'none' | 'oauth';
  catalogConfigVersion: number;
  catalogId: string;
  configuration: ConnectorConfiguration;
  createdAt: string;
  createdByActorId: ProductId;
  credentialId: ProductId | null;
  endpointUrl: string;
  failureCode: string | null;
  failureSummary: string | null;
  grantedScopes?: string[];
  id: ProductId;
  idempotencyKey?: string | null;
  installedAt?: string;
  lastHealthCheckAt: string | null;
  lastToolSyncAt: string | null;
  requestHash?: string;
  revision: number;
  revokedAt: string | null;
  selectedCapabilities: string[];
  status: ConnectorInstallationStatus;
  statusReason?: string | null;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface ConnectorInstallationPage {
  items: ConnectorInstallationRecord[];
  nextCursor: ConnectorInstallationCursor | null;
}

export interface InstallConnectorCommand {
  catalogId: string;
  configuration: ConnectorConfiguration;
  credentialId?: ProductId | null;
  idempotencyKey?: string | null;
  installationId: ProductId;
  requestHash: string;
  selectedCapabilities: string[];
}

export interface InstallConnectorRequest {
  catalogId: string;
  configuration: ConnectorConfiguration;
  credentialId?: ProductId | null;
  idempotencyKey?: string | null;
  selectedCapabilities: string[];
}

export interface RegisterCustomConnectorRequest {
  apiKey?: string;
  authType: 'api-key' | 'none' | 'oauth';
  description: string;
  displayName: string;
  endpointUrl: string;
  idempotencyKey: string;
  scopes: string[];
}

export interface InspectConnectorAuthRequest {
  endpointUrl: string;
}

export interface CustomConnectorCredentialEnvelope {
  algorithm: 'A256GCM';
  ciphertext: string;
  dataNonce: string;
  dataTag: string;
  hint: string | null;
  keyVersion: string;
  version: 1;
  wrappedKey: string;
  wrappingNonce: string;
  wrappingTag: string;
}

export interface RegisterCustomConnectorCommand
  extends Omit<RegisterCustomConnectorRequest, 'apiKey'> {
  auditEventId: ProductId | null;
  catalogId: string;
  credential: CustomConnectorCredentialEnvelope | null;
  credentialId: ProductId | null;
  installationId: ProductId;
  requestHash: string;
}

export interface ListConnectorCatalogQuery {
  afterId?: string | null;
  limit: number;
}

export interface ListConnectorInstallationsQuery {
  cursor?: ConnectorInstallationCursor | null;
  limit: number;
}

export function validateConnectorCatalogItem(raw: unknown): ConnectorCatalogItem {
  if (!raw || typeof raw !== 'object') {
    throw new Error('INVALID_CONNECTOR_CATALOG_ITEM');
  }

  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const displayName = typeof obj.displayName === 'string' ? obj.displayName.trim() : (typeof obj.name === 'string' ? obj.name.trim() : '');

  if (!id || !displayName) {
    throw new Error('INVALID_CONNECTOR_CATALOG_ITEM');
  }

  const now = new Date().toISOString();

  return {
    allowedCapabilities: Array.isArray(obj.allowedCapabilities) ? obj.allowedCapabilities.filter((c): c is string => typeof c === 'string') : [],
    authType: (['none', 'api-key', 'oauth'].includes(obj.authType as string) ? obj.authType : 'none') as ConnectorCatalogItem['authType'],
    category: typeof obj.category === 'string' ? obj.category.trim() : 'general',
    configVersion: typeof obj.configVersion === 'number' ? obj.configVersion : 1,
    defaultEndpointUrl: typeof obj.defaultEndpointUrl === 'string' ? obj.defaultEndpointUrl : '',
    defaultScopes: Array.isArray(obj.defaultScopes) ? obj.defaultScopes.filter((s): s is string => typeof s === 'string') : [],
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    displayName,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    id,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
  };
}
