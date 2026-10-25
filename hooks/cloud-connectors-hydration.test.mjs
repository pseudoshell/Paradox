import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Unit tests for connector readiness store, request deduplication,
 * bounded concurrency (max 2), and auth-generation protection.
 */

// Simulated store logic matching hooks/use-cloud-connectors.ts
class ConnectorWarmupController {
  constructor(options = {}) {
    this.maxConcurrent = options.maxConcurrent ?? 2;
    this.activeLoads = 0;
    this.queue = [];
    this.inFlight = new Map();
    this.tools = new Map();
    this.readiness = new Map();
    this.syncVersions = new Map();
    this.authGeneration = 1;
    this.networkCallCount = 0;
    this.installations = [];
  }

  getAuthGeneration() {
    return this.authGeneration;
  }

  isCurrentAuthGeneration(gen) {
    return gen === this.authGeneration;
  }

  reset() {
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item.reject(new Error('Connector store reset'));
    }
    this.inFlight.clear();
    this.activeLoads = 0;
    this.tools.clear();
    this.readiness.clear();
    this.syncVersions.clear();
  }

  advanceAuth() {
    this.authGeneration += 1;
    this.reset();
  }

  processQueue() {
    while (this.activeLoads < this.maxConcurrent && this.queue.length > 0) {
      const item = this.queue.shift();
      if (!this.isCurrentAuthGeneration(item.generation)) {
        item.reject(new Error('Auth generation expired'));
        continue;
      }
      this.activeLoads += 1;
      this.executeLoad(item.installationId, item.generation)
        .then(tools => {
          this.activeLoads -= 1;
          this.inFlight.delete(item.installationId);
          this.processQueue();
          item.resolve(tools);
        })
        .catch(err => {
          this.activeLoads -= 1;
          this.inFlight.delete(item.installationId);
          this.processQueue();
          item.reject(err);
        });
    }
  }

  async executeLoad(installationId, generation) {
    this.networkCallCount += 1;
    try {
      const result = await this.mockFetchTools(installationId);
      if (!this.isCurrentAuthGeneration(generation)) {
        return result.tools;
      }
      const installation = this.installations.find(item => item.id === installationId);
      this.tools.set(installationId, result.tools);
      this.readiness.set(installationId, result.tools.length > 0 ? 'ready' : 'empty');
      this.syncVersions.set(installationId, installation?.lastToolSyncAt ?? null);
      return result.tools;
    } catch (cause) {
      if (this.isCurrentAuthGeneration(generation)) {
        this.readiness.set(installationId, 'error');
      }
      throw cause;
    }
  }

  ensureToolsLoaded(installationId, priority = false) {
    const installation = this.installations.find(item => item.id === installationId);
    const syncVersion = installation?.lastToolSyncAt ?? null;
    const currentReadiness = this.readiness.get(installationId);
    const isUpToDate =
      this.tools.has(installationId) &&
      this.syncVersions.get(installationId) === syncVersion &&
      currentReadiness !== 'error';

    if (isUpToDate) {
      return Promise.resolve(this.tools.get(installationId) ?? []);
    }

    const existing = this.inFlight.get(installationId);
    if (existing) {
      return existing;
    }

    const generation = this.getAuthGeneration();
    this.readiness.set(installationId, 'loading');

    const promise = new Promise((resolve, reject) => {
      const queueEntry = {
        installationId,
        resolve,
        reject,
        generation,
      };
      if (priority) {
        this.queue.unshift(queueEntry);
      } else {
        this.queue.push(queueEntry);
      }
    });

    this.inFlight.set(installationId, promise);
    this.processQueue();
    return promise;
  }
}

test('CONNECTORS-REOPEN-01: Deduplication - Multiple callers for same installation share in-flight promise', async () => {
  const controller = new ConnectorWarmupController();
  controller.installations = [{ id: 'inst-1', lastToolSyncAt: '2026-10-07T00:00:00Z' }];

  let resolveFetch;
  controller.mockFetchTools = () => new Promise(res => { resolveFetch = res; });

  const p1 = controller.ensureToolsLoaded('inst-1');
  const p2 = controller.ensureToolsLoaded('inst-1');
  assert.equal(controller.inFlight.size, 1);
  assert.equal(controller.networkCallCount, 1);
  assert.equal(controller.readiness.get('inst-1'), 'loading');

  resolveFetch({ tools: [{ name: 'search_files', inputSchema: {} }] });
  const [t1, t2] = await Promise.all([p1, p2]);

  assert.equal(t1.length, 1);
  assert.equal(t2.length, 1);
  assert.equal(controller.networkCallCount, 1);
  assert.equal(controller.readiness.get('inst-1'), 'ready');
});

test('CONNECTORS-REOPEN-01: Bounded Concurrency - Never exceeds 2 concurrent tool fetches', async () => {
  const controller = new ConnectorWarmupController({ maxConcurrent: 2 });
  controller.installations = [
    { id: 'inst-1', lastToolSyncAt: '2026-10-07T00:00:00Z' },
    { id: 'inst-2', lastToolSyncAt: '2026-10-07T00:00:00Z' },
    { id: 'inst-3', lastToolSyncAt: '2026-10-07T00:00:00Z' },
    { id: 'inst-4', lastToolSyncAt: '2026-10-07T00:00:00Z' },
  ];

  const resolvers = new Map();
  controller.mockFetchTools = (id) => new Promise(res => {
    resolvers.set(id, res);
  });

  // Launch 4 requests
  const p1 = controller.ensureToolsLoaded('inst-1');
  const p2 = controller.ensureToolsLoaded('inst-2');
  const p3 = controller.ensureToolsLoaded('inst-3');
  const p4 = controller.ensureToolsLoaded('inst-4');

  // Concurrency is bounded to 2
  assert.equal(controller.activeLoads, 2);
  assert.equal(controller.networkCallCount, 2);
  assert.equal(controller.queue.length, 2);

  // Resolve first one -> third one starts
  resolvers.get('inst-1')({ tools: [{ name: 'tool-1' }] });
  await p1;
  assert.equal(controller.activeLoads, 2);
  assert.equal(controller.networkCallCount, 3);
  assert.equal(controller.queue.length, 1);

  // Resolve second one -> fourth one starts
  resolvers.get('inst-2')({ tools: [] });
  await p2;
  assert.equal(controller.activeLoads, 2);
  assert.equal(controller.networkCallCount, 4);
  assert.equal(controller.queue.length, 0);

  // Resolve remaining started requests
  resolvers.get('inst-3')({ tools: [{ name: 'tool-3' }] });
  resolvers.get('inst-4')({ tools: [{ name: 'tool-4' }] });

  await Promise.all([p3, p4]);
  assert.equal(controller.activeLoads, 0);
  assert.equal(controller.readiness.get('inst-2'), 'empty');
  assert.equal(controller.readiness.get('inst-3'), 'ready');
});

test('CONNECTORS-REOPEN-01: Version Invalidation - Re-fetches when lastToolSyncAt changes', async () => {
  const controller = new ConnectorWarmupController();
  controller.installations = [{ id: 'inst-1', lastToolSyncAt: '2026-10-07T00:00:00Z' }];

  controller.mockFetchTools = () => Promise.resolve({ tools: [{ name: 'v1' }] });
  await controller.ensureToolsLoaded('inst-1');
  assert.equal(controller.networkCallCount, 1);
  assert.equal(controller.tools.get('inst-1')[0].name, 'v1');

  // Calling again with same version returns cached
  await controller.ensureToolsLoaded('inst-1');
  assert.equal(controller.networkCallCount, 1);

  // Installation sync version updates
  controller.installations[0].lastToolSyncAt = '2026-10-07T01:00:00Z';
  controller.mockFetchTools = () => Promise.resolve({ tools: [{ name: 'v2' }] });
  await controller.ensureToolsLoaded('inst-1');
  assert.equal(controller.networkCallCount, 2);
  assert.equal(controller.tools.get('inst-1')[0].name, 'v2');
});

test('CONNECTORS-REOPEN-01: Account switch / auth isolation - Discards stale responses and aborts pending queue', async () => {
  const controller = new ConnectorWarmupController();
  controller.installations = [
    { id: 'userA-inst-1', lastToolSyncAt: '2026-10-07T00:00:00Z' },
    { id: 'userA-inst-2', lastToolSyncAt: '2026-10-07T00:00:00Z' },
  ];

  let delayedResolve;
  controller.mockFetchTools = (id) => new Promise(res => {
    if (id === 'userA-inst-1') delayedResolve = res;
    else res({ tools: [] });
  });

  const p1 = controller.ensureToolsLoaded('userA-inst-1');
  const p2 = controller.ensureToolsLoaded('userA-inst-2');

  // User logs out / switches accounts
  controller.advanceAuth();

  // Delayed request resolves from previous account
  delayedResolve({ tools: [{ name: 'secret-corporate-tool' }] });

  // Store must not have populated with user A's data
  assert.equal(controller.tools.has('userA-inst-1'), false);
  assert.equal(controller.readiness.has('userA-inst-1'), false);
  assert.equal(controller.tools.size, 0);
});
