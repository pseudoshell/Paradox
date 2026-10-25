import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnectorStore } from './client-store.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function fixture(ids = ['a']) {
  let generation = 1;
  let installations = ids.map(id => ({ id, status: 'active', lastToolSyncAt: 'v1' }));
  const reads = [];
  const metadataReads = [];
  let metadataOverride = null;
  const store = createConnectorStore({
    getAuthGeneration: () => generation,
    isCurrentAuthGeneration: value => value === generation,
    listCatalog: async () => ({ items: [{ id: 'catalog' }], nextId: null }),
    listInstallations: signal => {
      metadataReads.push(signal);
      return metadataOverride ? metadataOverride.promise : Promise.resolve({ items: installations, nextCursor: null });
    },
    listTools: (id, signal) => {
      const pending = deferred();
      reads.push({ id, signal, ...pending });
      return pending.promise;
    },
  });
  return {
    store, reads, metadataReads,
    changeInstallations: next => { installations = next; },
    advance: () => { generation++; store.reset(); },
    deferMetadata: () => { metadataOverride = deferred(); return metadataOverride; },
    restoreMetadata: () => { metadataOverride = null; },
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('real store hydrates persisted tools and deduplicates concurrent consumers', async () => {
  const { store, reads } = fixture();
  await store.load();
  assert.equal(reads.length, 1);
  assert.equal(store.getSnapshot().toolReadiness.get('a'), 'loading');
  const first = store.ensureToolsLoaded('a');
  assert.equal(first, store.ensureToolsLoaded('a', true));
  reads[0].resolve({ tools: [{ name: 'tool' }] });
  await first;
  assert.equal(store.getSnapshot().toolReadiness.get('a'), 'ready');
  await store.load(true);
  assert.equal(reads.length, 1);
});

test('real queue retains concurrency accounting across account reset and old completion', async () => {
  const f = fixture(['a', 'b', 'c', 'd']);
  await f.store.load();
  assert.equal(f.reads.length, 2);
  f.advance();
  assert.ok(f.reads.slice(0, 2).every(read => read.signal.aborted));
  await f.store.load();
  assert.equal(f.reads.length, 2);
  f.reads[0].resolve({ tools: [{ name: 'old' }] });
  await settle();
  assert.equal(f.reads.length, 3);
  f.reads[1].resolve({ tools: [{ name: 'old' }] });
  await settle();
  assert.equal(f.reads.length, 4);
  const newA = f.store.ensureToolsLoaded('a');
  assert.equal(newA, f.store.ensureToolsLoaded('a'));
  assert.equal(f.store.getSnapshot().tools.size, 0);
  f.reads[2].resolve({ tools: [{ name: 'new' }] });
  await newA;
  await settle();
  assert.equal(f.reads.length, 5);
  f.reads[3].resolve({ tools: [] });
  await settle();
  f.reads.slice(4).forEach(read => read.resolve({ tools: [] }));
  await settle();
});

test('real store discards a read whose sync version changed and fetches the new version', async () => {
  const f = fixture();
  await f.store.load();
  const stale = f.store.ensureToolsLoaded('a');
  const rejected = assert.rejects(stale, { name: 'AbortError' });
  f.changeInstallations([{ id: 'a', status: 'active', lastToolSyncAt: 'v2' }]);
  await f.store.load(true);
  await rejected;
  assert.equal(f.reads.length, 2);
  assert.ok(f.reads[0].signal.aborted);
  f.reads[0].resolve({ tools: [{ name: 'old' }] });
  await settle();
  assert.equal(f.store.getSnapshot().tools.has('a'), false);
  const fresh = f.store.ensureToolsLoaded('a');
  f.reads[1].resolve({ tools: [{ name: 'new' }] });
  await fresh;
  assert.equal(f.store.getSnapshot().toolSyncVersions.get('a'), 'v2');
  assert.equal(f.store.getSnapshot().tools.get('a')[0].name, 'new');
});

test('failed hydration does not retry on unchanged metadata but explicit retry works', async () => {
  const f = fixture();
  await f.store.load();
  f.reads[0].reject(new Error('unavailable'));
  await settle();
  assert.equal(f.store.getSnapshot().toolReadiness.get('a'), 'error');
  for (let i = 0; i < 4; i++) await f.store.load(true);
  assert.equal(f.reads.length, 1);
  const retry = f.store.ensureToolsLoaded('a', true);
  f.reads[1].resolve({ tools: [] });
  await retry;
  assert.equal(f.store.getSnapshot().toolReadiness.get('a'), 'empty');
  await f.store.load(true);
  assert.equal(f.reads.length, 2);
});

test('a new sync version makes failed definitions eligible for one new hydration', async () => {
  const f = fixture();
  await f.store.load();
  f.reads[0].reject(new Error('unavailable'));
  await settle();
  f.changeInstallations([{ id: 'a', status: 'active', lastToolSyncAt: 'v2' }]);
  await f.store.load(true);
  assert.equal(f.reads.length, 2);
  f.reads[1].resolve({ tools: [] });
  await settle();
});

test('revocation evicts cached tools and prevents delayed reads from resurrecting them', async () => {
  const f = fixture();
  await f.store.load();
  f.changeInstallations([{ id: 'a', status: 'revoked', lastToolSyncAt: 'v1' }]);
  await f.store.load(true);
  f.reads[0].resolve({ tools: [{ name: 'stale' }] });
  await settle();
  assert.equal(f.store.getSnapshot().tools.has('a'), false);
  await assert.rejects(f.store.ensureToolsLoaded('a'), /not available/);
});

test('explicit sync cache supersedes a pending read without being overwritten', async () => {
  const f = fixture();
  await f.store.load();
  f.store.cacheTools('a', [{ name: 'synced' }], 'v2');
  f.reads[0].resolve({ tools: [{ name: 'stale' }] });
  await settle();
  assert.equal(f.store.getSnapshot().tools.get('a')[0].name, 'synced');
  f.changeInstallations([{ id: 'a', status: 'active', lastToolSyncAt: 'v2' }]);
  await f.store.load(true);
  assert.equal(f.reads.length, 1);
});

test('old metadata finalizer cannot clear the new account request', async () => {
  const f = fixture([]);
  const oldMetadata = f.deferMetadata();
  const oldLoad = f.store.load();
  f.advance();
  const newMetadata = f.deferMetadata();
  const newLoad = f.store.load();
  oldMetadata.resolve({ items: [], nextCursor: null });
  await oldLoad;
  assert.equal(f.store.load(), newLoad);
  assert.equal(f.metadataReads.length, 2);
  newMetadata.resolve({ items: [], nextCursor: null });
  await newLoad;
});

test('queued priority request overtakes remaining background reads without duplication', async () => {
  const f = fixture(['a', 'b', 'c', 'd']);
  await f.store.load();
  const selected = f.store.ensureToolsLoaded('d', true);
  f.reads[0].resolve({ tools: [] });
  await settle();
  assert.equal(f.reads[2].id, 'd');
  f.reads[2].resolve({ tools: [] });
  await selected;
  await settle();
  assert.equal(f.reads[3].id, 'c');
  f.reads[1].resolve({ tools: [] });
  f.reads[3].resolve({ tools: [] });
  await settle();
});
