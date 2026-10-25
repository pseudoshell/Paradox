'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { MCPIntegration } from '@/lib/connectors/ui-types';
import { listCloudConnectorCatalog, listCloudConnectorInstallations, listCloudConnectorTools } from '@/lib/connectors/client';
import type { ConnectorInstallationRecord } from '@/lib/connectors/types';
import { createConnectorStore } from '@/lib/connectors/client-store';
import type { ToolReadinessStatus } from '@/lib/connectors/client-store';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';

export type { ToolReadinessStatus } from '@/lib/connectors/client-store';

export interface CloudMcpIntegration extends MCPIntegration {
  catalogId: string;
  cloudStatus: ConnectorInstallationRecord['status'];
  toolReadiness: ToolReadinessStatus;
}

const store = createConnectorStore({
  listCatalog: listCloudConnectorCatalog,
  listInstallations: listCloudConnectorInstallations,
  listTools: listCloudConnectorTools,
  getAuthGeneration,
  isCurrentAuthGeneration,
});
const serverSnapshot = store.getSnapshot();
let subscribers = 0;
let lastFocusRefreshAt = 0;

export const cacheCloudConnectorTools = store.cacheTools;
export const evictCloudConnectorTools = store.evictTools;
export const ensureToolsLoaded = store.ensureToolsLoaded;

export function resetCloudConnectors(): void {
  lastFocusRefreshAt = 0;
  store.reset();
}

export function notifyCloudConnectorsChanged(): void {
  void store.load(true);
}

function handleAuthChanged(): void {
  resetCloudConnectors();
  void store.load(true);
}

function handleFocus(): void {
  const now = Date.now();
  if (now - lastFocusRefreshAt < 30_000) return;
  lastFocusRefreshAt = now;
  void store.load(true);
}

function subscribe(listener: () => void): () => void {
  const unsubscribe = store.subscribe(listener);
  subscribers++;
  if (subscribers === 1 && typeof window !== 'undefined') {
    window.addEventListener('focus', handleFocus);
    window.addEventListener('paradox:auth-changed', handleAuthChanged);
    void store.load();
  }
  return () => {
    unsubscribe();
    subscribers--;
    if (subscribers === 0 && typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('paradox:auth-changed', handleAuthChanged);
    }
  };
}

export function useCloudConnectors() {
  const state = useSyncExternalStore(subscribe, store.getSnapshot, () => serverSnapshot);
  const reload = useCallback(() => store.load(true), []);
  const loadTools = useCallback((id: string) => store.ensureToolsLoaded(id, true), []);
  const integrations = useMemo<CloudMcpIntegration[]>(() => {
    const catalogById = new Map(state.catalog.map(item => [item.id, item]));
    return state.installations.filter(item => item.status !== 'revoked').map(installation => {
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
        lastToolSync: installation.lastToolSyncAt ? Date.parse(installation.lastToolSyncAt) : 0,
        name: item?.displayName ?? installation.catalogId,
        status: mapStatus(installation.status),
        toolReadiness: state.toolReadiness.get(installation.id) ?? 'idle',
        url: installation.endpointUrl,
      };
    });
  }, [state.catalog, state.installations, state.tools, state.toolReadiness]);

  return {
    catalog: state.catalog, installations: state.installations,
    error: state.error, loading: state.loading, toolReadiness: state.toolReadiness,
    integrations, ensureToolsLoaded, loadTools, reload,
  };
}

function mapStatus(status: ConnectorInstallationRecord['status']): MCPIntegration['status'] {
  if (status === 'active' || status === 'degraded') return 'connected';
  if (status === 'reauth_required') return 'expired';
  if (status === 'failed') return 'error';
  return 'disconnected';
}
