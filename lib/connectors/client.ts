'use client';

import type {
  ConnectorCatalogPage,
  ConnectorInstallationPage,
  ConnectorInstallationRecord,
} from './types';
import type { ConnectorToolRecord } from './tool-repository';
import type { ConnectorAuthInspection } from './auth-detection';

interface ApiError {
  code?: unknown;
  message?: unknown;
  retryable?: unknown;
}

export class ConnectorClientError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'ConnectorClientError';
    this.code = code;
    this.retryable = retryable;
  }
}

export async function listCloudConnectorCatalog(signal?: AbortSignal): Promise<ConnectorCatalogPage> {
  return requestJson('/api/connectors/catalog?limit=100', { signal });
}

export async function listCloudConnectorInstallations(signal?: AbortSignal): Promise<ConnectorInstallationPage> {
  return requestJson('/api/connectors?limit=100', { signal });
}

export async function installCloudConnector(
  catalogId: string,
): Promise<ConnectorInstallationRecord> {
  return requestJson('/api/connectors', {
    method: 'POST',
    body: JSON.stringify({
      catalogId,
      configuration: {},
      credentialId: null,
      idempotencyKey: crypto.randomUUID(),
      selectedCapabilities: [],
    }),
  });
}

export async function registerCustomCloudConnector(input: {
  apiKey?: string;
  authType: 'api-key' | 'none' | 'oauth';
  description?: string;
  displayName: string;
  endpointUrl: string;
  scopes?: string[];
}): Promise<ConnectorInstallationRecord> {
  return requestJson('/api/connectors/custom', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      description: input.description ?? 'Custom MCP connector.',
      idempotencyKey: crypto.randomUUID(),
      scopes: input.scopes ?? [],
    }),
  });
}

export async function inspectCloudConnectorAuth(
  endpointUrl: string,
  signal?: AbortSignal,
): Promise<ConnectorAuthInspection> {
  return requestJson('/api/connectors/inspect', {
    method: 'POST',
    body: JSON.stringify({ endpointUrl }),
    signal,
  });
}

export async function disconnectCloudConnector(
  installationId: string,
): Promise<ConnectorInstallationRecord> {
  return requestJson(
    `/api/connectors/${encodeURIComponent(installationId)}`,
    { method: 'DELETE' },
  );
}

export async function checkCloudConnectorHealth(
  installationId: string,
): Promise<{
  checkedAt: string;
  healthy: boolean;
  installation: ConnectorInstallationRecord;
}> {
  return requestJson(
    `/api/connectors/${encodeURIComponent(installationId)}/health`,
    { method: 'POST' },
  );
}

export async function startCloudConnectorOAuth(
  installationId: string,
): Promise<{ authorizationUrl: string; expiresAt: string }> {
  return requestJson(
    `/api/connectors/${encodeURIComponent(installationId)}/oauth/authorize`,
    { method: 'POST' },
  );
}

export async function listCloudConnectorTools(
  installationId: string,
  signal?: AbortSignal,
): Promise<{ tools: ConnectorToolRecord[] }> {
  return requestJson(
    `/api/connectors/${encodeURIComponent(installationId)}/tools`,
    { signal },
  );
}

export async function syncCloudConnectorTools(
  installationId: string,
): Promise<{
  skipped: { code: string; name: string }[];
  syncedAt: string;
  tools: ConnectorToolRecord[];
}> {
  return requestJson(
    `/api/connectors/${encodeURIComponent(installationId)}/tools`,
    { method: 'POST' },
  );
}

async function requestJson<Result>(
  url: string,
  init: RequestInit = {},
): Promise<Result> {
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => null) as ApiError | null;
  if (!response.ok) {
    throw new ConnectorClientError(
      typeof body?.code === 'string' ? body.code : 'CONNECTOR_REQUEST_FAILED',
      typeof body?.message === 'string'
        ? body.message
        : 'The connector request could not be completed.',
      body?.retryable === true,
    );
  }
  return body as Result;
}
