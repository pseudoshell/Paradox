import type { ConnectorCatalogPage, ConnectorCatalogRecord, ConnectorInstallationPage, ConnectorInstallationRecord } from './types';
import type { ConnectorToolRecord } from './tool-repository';

export type ToolReadinessStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export interface ConnectorSnapshot {
  catalog: ConnectorCatalogRecord[];
  installations: ConnectorInstallationRecord[];
  loading: boolean;
  error: string | null;
  tools: ReadonlyMap<string, ConnectorToolRecord[]>;
  toolReadiness: ReadonlyMap<string, ToolReadinessStatus>;
  toolSyncVersions: ReadonlyMap<string, string | null>;
}

interface StoreDependencies {
  listCatalog: (signal: AbortSignal) => Promise<ConnectorCatalogPage>;
  listInstallations: (signal: AbortSignal) => Promise<ConnectorInstallationPage>;
  listTools: (id: string, signal: AbortSignal) => Promise<{ tools: ConnectorToolRecord[] }>;
  getAuthGeneration: () => number;
  isCurrentAuthGeneration: (generation: number) => boolean;
}

interface ToolRequest {
  id: string;
  version: string | null;
  epoch: number;
  generation: number;
  controller: AbortController;
  promise: Promise<ConnectorToolRecord[]>;
  resolve: (tools: ConnectorToolRecord[]) => void;
  reject: (error: unknown) => void;
}

function emptySnapshot(): ConnectorSnapshot {
  return {
    catalog: [], installations: [], loading: true, error: null,
    tools: new Map(), toolReadiness: new Map(), toolSyncVersions: new Map(),
  };
}

function usable(installation: ConnectorInstallationRecord): boolean {
  return installation.status === 'active' || installation.status === 'degraded';
}

export function createConnectorStore(deps: StoreDependencies) {
  let snapshot = emptySnapshot();
  let epoch = 0;
  let metadataRequest: {
    controller: AbortController;
    promise: Promise<void>;
    refreshRequested: boolean;
  } | null = null;
  const listeners = new Set<() => void>();
  const requests = new Map<string, ToolRequest>();
  const queue: ToolRequest[] = [];
  const active = new Set<ToolRequest>();

  function update(next: Partial<ConnectorSnapshot>) {
    snapshot = { ...snapshot, ...next };
    for (const listener of Array.from(listeners)) listener();
  }

  function cancel(id: string) {
    const request = requests.get(id);
    if (!request) return;
    requests.delete(id);
    request.controller.abort();
    request.reject(new DOMException('Connector load superseded', 'AbortError'));
    const index = queue.indexOf(request);
    if (index >= 0) queue.splice(index, 1);
  }

  function current(request: ToolRequest) {
    const installation = snapshot.installations.find(item => item.id === request.id);
    return request.epoch === epoch
      && deps.isCurrentAuthGeneration(request.generation)
      && !request.controller.signal.aborted
      && requests.get(request.id) === request
      && installation !== undefined && usable(installation)
      && installation.lastToolSyncAt === request.version;
  }

  function processQueue() {
    while (active.size < 2 && queue.length > 0) {
      const request = queue.shift()!;
      if (!current(request)) {
        cancel(request.id);
        continue;
      }
      active.add(request);
      void run(request);
    }
  }

  async function run(request: ToolRequest) {
    try {
      const result = await deps.listTools(request.id, request.controller.signal);
      if (!current(request)) throw new DOMException('Connector load superseded', 'AbortError');
      const tools = new Map(snapshot.tools);
      const toolReadiness = new Map(snapshot.toolReadiness);
      const toolSyncVersions = new Map(snapshot.toolSyncVersions);
      tools.set(request.id, result.tools);
      toolReadiness.set(request.id, result.tools.length ? 'ready' : 'empty');
      toolSyncVersions.set(request.id, request.version);
      update({ tools, toolReadiness, toolSyncVersions });
      request.resolve(result.tools);
    } catch (error) {
      if (current(request)) {
        const toolReadiness = new Map(snapshot.toolReadiness);
        toolReadiness.set(request.id, 'error');
        update({ toolReadiness });
      }
      request.reject(error);
    } finally {
      active.delete(request);
      if (requests.get(request.id) === request) requests.delete(request.id);
      processQueue();
    }
  }

  function ensureToolsLoaded(id: string, priority = false): Promise<ConnectorToolRecord[]> {
    const installation = snapshot.installations.find(item => item.id === id);
    if (!installation || !usable(installation)) {
      return Promise.reject(new Error('Connector is not available'));
    }
    const version = installation.lastToolSyncAt;
    if (snapshot.tools.has(id) && snapshot.toolSyncVersions.get(id) === version) {
      return Promise.resolve(snapshot.tools.get(id)!);
    }
    const existing = requests.get(id);
    if (existing && current(existing)) {
      const index = queue.indexOf(existing);
      if (priority && index >= 0) {
        queue.splice(index, 1);
        queue.unshift(existing);
      }
      return existing.promise;
    }
    cancel(id);
    let resolve!: ToolRequest['resolve'];
    let reject!: ToolRequest['reject'];
    const promise = new Promise<ConnectorToolRecord[]>((accept, fail) => {
      resolve = accept;
      reject = fail;
    });
    const request: ToolRequest = {
      id, version, epoch, generation: deps.getAuthGeneration(),
      controller: new AbortController(), promise, resolve, reject,
    };
    requests.set(id, request);
    if (priority) queue.unshift(request);
    else queue.push(request);
    const toolReadiness = new Map(snapshot.toolReadiness);
    const toolSyncVersions = new Map(snapshot.toolSyncVersions);
    toolReadiness.set(id, 'loading');
    toolSyncVersions.set(id, version);
    update({ toolReadiness, toolSyncVersions });
    processQueue();
    return promise;
  }

  function evictTools(id: string) {
    cancel(id);
    const tools = new Map(snapshot.tools);
    const toolReadiness = new Map(snapshot.toolReadiness);
    const toolSyncVersions = new Map(snapshot.toolSyncVersions);
    tools.delete(id);
    toolReadiness.delete(id);
    toolSyncVersions.delete(id);
    update({ tools, toolReadiness, toolSyncVersions });
  }

  function cacheTools(id: string, records: ConnectorToolRecord[], syncVersion?: string | null) {
    const installation = snapshot.installations.find(item => item.id === id);
    if (!installation || installation.status === 'revoked') return;
    cancel(id);
    const tools = new Map(snapshot.tools);
    const toolReadiness = new Map(snapshot.toolReadiness);
    const toolSyncVersions = new Map(snapshot.toolSyncVersions);
    tools.set(id, records);
    toolReadiness.set(id, records.length ? 'ready' : 'empty');
    toolSyncVersions.set(id, syncVersion === undefined ? installation.lastToolSyncAt : syncVersion);
    update({ tools, toolReadiness, toolSyncVersions });
    processQueue();
  }

  function reset() {
    epoch++;
    metadataRequest?.controller.abort();
    metadataRequest = null;
    for (const id of Array.from(requests.keys())) cancel(id);
    update(emptySnapshot());
  }

  function load(force = false): Promise<void> {
    if (metadataRequest) {
      metadataRequest.refreshRequested ||= force;
      return metadataRequest.promise;
    }
    if (!force && !snapshot.loading && snapshot.catalog.length) return Promise.resolve();
    const requestEpoch = epoch;
    const generation = deps.getAuthGeneration();
    const controller = new AbortController();
    const request = { controller, promise: Promise.resolve(), refreshRequested: false };
    metadataRequest = request;
    const isCurrent = () => epoch === requestEpoch
      && deps.isCurrentAuthGeneration(generation)
      && metadataRequest === request && !controller.signal.aborted;
    request.promise = Promise.all([
      deps.listCatalog(controller.signal), deps.listInstallations(controller.signal),
    ]).then(([catalog, installations]) => {
      if (!isCurrent()) return;
      const tools = new Map(snapshot.tools);
      const toolReadiness = new Map(snapshot.toolReadiness);
      const toolSyncVersions = new Map(snapshot.toolSyncVersions);
      const byId = new Map(installations.items.map(item => [item.id as string, item]));
      const cachedIds = new Set([
        ...Array.from(tools.keys()), ...Array.from(toolReadiness.keys()), ...Array.from(requests.keys()),
      ]);
      for (const id of Array.from(cachedIds)) {
        const installation = byId.get(id);
        const pending = requests.get(id);
        if (!installation || !usable(installation)
          || (toolSyncVersions.has(id) && toolSyncVersions.get(id) !== installation.lastToolSyncAt)
          || (pending && pending.version !== installation.lastToolSyncAt)) {
          cancel(id);
          tools.delete(id);
          toolReadiness.delete(id);
          toolSyncVersions.delete(id);
        }
      }
      update({ catalog: catalog.items, installations: installations.items,
        loading: false, error: null, tools, toolReadiness, toolSyncVersions });
      for (const installation of installations.items) {
        if (usable(installation) && !toolReadiness.has(installation.id)) {
          void ensureToolsLoaded(installation.id).catch(() => undefined);
        }
      }
    }).catch(error => {
      if (isCurrent()) update({ loading: false, error: error instanceof Error ? error.message : 'Connectors are unavailable.' });
    }).finally(() => {
      if (metadataRequest !== request) return;
      metadataRequest = null;
      if (request.refreshRequested && requestEpoch === epoch && deps.isCurrentAuthGeneration(generation)) {
        void load(true);
      }
    });
    return request.promise;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load, reset, ensureToolsLoaded, cacheTools, evictTools,
  };
}
