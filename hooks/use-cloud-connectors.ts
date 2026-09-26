'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { MCPIntegration } from '@/lib/connectors/ui-types';

import {
  listCloudConnectorCatalog,
  listCloudConnectorInstallations,
  listCloudConnectorTools,
} from '@/lib/connectors/client';
import type { ConnectorCatalogRecord, ConnectorInstallationRecord } from '@/lib/connectors/types';
import type { ConnectorToolRecord } from '@/lib/connectors/tool-repository';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';

export interface CloudMcpIntegration extends MCPIntegration {
  catalogId: string;
  cloudStatus: ConnectorInstallationRecord['status'];
}

interface ConnectorSnapshot {
  catalog: ConnectorCatalogRecord[];
  error: string | null;
  installations: ConnectorInstallationRecord[];
  loading: boolean;
  tools: ReadonlyMap<string, ConnectorToolRecord[]>;
}

const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let refreshRequested = false;
let snapshot: ConnectorSnapshot = {
  catalog: [],
  error: null,
  installations: [],
  loading: true,
  tools: new Map(),
};
const serverSnapshot: ConnectorSnapshot = snapshot;

export function resetCloudConnectors(): void {
  inFlight = null;
  refreshRequested = false;
  updateSnapshot({
    error: null,
    installations: [],
    loading: true,
    tools: new Map(),
  });
}

export function notifyCloudConnectorsChanged(): void {
  void loadCloudState(true);
}

export function cacheCloudConnectorTools(
  installationId: string,
  tools: ConnectorToolRecord[],
): void {
  const nextTools = new Map(snapshot.tools);
  nextTools.set(installationId, tools);
  updateSnapshot({ tools: nextTools });
}

export function evictCloudConnectorTools(installationId: string): void {
  if (!snapshot.tools.has(installationId)) return;
  const nextTools = new Map(snapshot.tools);
  nextTools.delete(installationId);
  updateSnapshot({ tools: nextTools });
}

export function useCloudConnectors() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const reload = useCallback(() => loadCloudState(true), []);
  const integrations = useMemo<CloudMcpIntegration[]>(() => {
    const catalogById = new Map(state.catalog.map(item => [item.id, item]));
    return state.installations
      .filter(installation => installation.status !== 'revoked')
      .map(installation => {
        const item = catalogById.get(installation.catalogId);
        const tools = state.tools.get(installation.id) ?? [];
        return {
          authType: installation.authType === 'api-key' ? 'apiKey' : installation.authType,
          cachedTools: tools.map(tool => ({
            description: tool.description,
            inputSchema: tool.inputSchema,
            name: tool.name,
            namespacedName: tool.name,
          })),
          catalogId: installation.catalogId,
          cloudStatus: installation.status,
          connectionMode: 'proxy',
          createdAt: Date.parse(installation.createdAt),
          id: installation.id,
          isEnabled: ['active', 'degraded'].includes(installation.status),
          lastToolSync: installation.lastToolSyncAt
            ? Date.parse(installation.lastToolSyncAt)
            : 0,
          name: item?.displayName ?? installation.catalogId,
          status: mapStatus(installation.status),
          url: installation.endpointUrl,
        };
      });
  }, [state.catalog, state.installations, state.tools]);
  const loadTools = useCallback(async (installationId: string) => {
    const result = await listCloudConnectorTools(installationId);
    cacheCloudConnectorTools(installationId, result.tools);
    return result.tools;
  }, []);

  return {
    catalog: state.catalog,
    error: state.error,
    installations: state.installations,
    integrations,
    loadTools,
    loading: state.loading,
    reload,
  };
}

function handleAuthChanged(): void {
  resetCloudConnectors();
  void loadCloudState(true);
}

function subscribe(listener: () => void): () => void {
  const wasEmpty = listeners.size === 0;
  listeners.add(listener);
  if (wasEmpty && typeof window !== 'undefined') {
    window.addEventListener('focus', handleFocus);
    window.addEventListener('paradox:auth-changed', handleAuthChanged);
    void loadCloudState();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('paradox:auth-changed', handleAuthChanged);
    }
  };
}

function getSnapshot(): ConnectorSnapshot {
  return snapshot;
}

function getServerSnapshot(): ConnectorSnapshot {
  return serverSnapshot;
}

function handleFocus(): void {
  void loadCloudState(true);
}

function loadCloudState(force = false): Promise<void> {
  if (inFlight) {
    refreshRequested ||= force;
    return inFlight;
  }
  if (!force && !snapshot.loading && snapshot.catalog.length > 0) {
    return Promise.resolve();
  }
  const requestGeneration = getAuthGeneration();
  inFlight = Promise.all([
    listCloudConnectorCatalog(),
    listCloudConnectorInstallations(),
  ]).then(([catalogPage, installationPage]) => {
    if (!isCurrentAuthGeneration(requestGeneration)) {
      return;
    }
    const activeIds = new Set<string>(installationPage.items.map(item => item.id));
    const nextTools = new Map(snapshot.tools);
    for (const id of Array.from(nextTools.keys())) {
      if (!activeIds.has(id)) nextTools.delete(id);
    }
    updateSnapshot({
      catalog: catalogPage.items,
      error: null,
      installations: installationPage.items,
      loading: false,
      tools: nextTools,
    });
  }).catch(cause => {
    if (!isCurrentAuthGeneration(requestGeneration)) {
      return;
    }
    updateSnapshot({
      error: cause instanceof Error ? cause.message : 'Connectors are unavailable.',
      loading: false,
    });
  }).finally(() => {
    inFlight = null;
    if (refreshRequested) {
      refreshRequested = false;
      void loadCloudState(true);
    }
  });
  return inFlight;
}

function updateSnapshot(next: Partial<ConnectorSnapshot>): void {
  snapshot = { ...snapshot, ...next };
  for (const listener of Array.from(listeners)) listener();
}

function mapStatus(
  status: ConnectorInstallationRecord['status'],
): MCPIntegration['status'] {
  if (status === 'active' || status === 'degraded') return 'connected';
  if (status === 'reauth_required') return 'expired';
  if (status === 'failed') return 'error';
  return 'disconnected';
}
