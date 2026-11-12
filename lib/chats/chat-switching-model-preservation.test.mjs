import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Pure logic unit test matching setChatMemoryCache in memory-cache.ts
test('Memory cache logic preserves modelId across state updates and rejects mode strings', () => {
  const cache = new Map();
  const getSidebarChatMetadata = (chatId) => {
    if (chatId === 'chat-with-meta') return { id: chatId, modelId: 'sonar-pro' };
    return null;
  };

  const isRealModel = (val) =>
    Boolean(val && val !== 'chat' && val !== 'search' && val !== 'research');

  const setChatMemoryCacheSim = (chatId, state) => {
    const existing = cache.get(chatId);
    const sidebarMeta = getSidebarChatMetadata(chatId);

    const resolvedModelId =
      (isRealModel(state.modelId) ? state.modelId : undefined) ||
      (isRealModel(existing?.modelId) ? existing?.modelId : undefined) ||
      (isRealModel(sidebarMeta?.modelId) ? sidebarMeta?.modelId : undefined);

    cache.set(chatId, {
      ...state,
      modelId: resolvedModelId,
    });
  };

  const chatId = 'test-chat-model-preservation-1';

  // 1. Initial state with modelId
  setChatMemoryCacheSim(chatId, {
    messages: [{ id: '1', role: 'user', content: 'hello' }],
    cloudUpdatedAt: '2026-09-26T18:00:00.000Z',
    hasMore: false,
    oldestPosition: 0,
    modelId: 'sonar',
  });

  let cached = cache.get(chatId);
  assert.equal(cached?.modelId, 'sonar');

  // 2. State update that doesn't explicitly specify modelId should NOT lose it
  setChatMemoryCacheSim(chatId, {
    messages: [
      { id: '1', role: 'user', content: 'hello' },
      { id: '2', role: 'assistant', content: 'hi' },
    ],
    cloudUpdatedAt: '2026-09-26T18:01:00.000Z',
    hasMore: false,
    oldestPosition: 0,
  });

  cached = cache.get(chatId);
  assert.equal(cached?.modelId, 'sonar', 'Existing modelId must be preserved across updates');

  // 3. State update that attempts to set an invalid mode string like 'chat' must NOT corrupt modelId
  setChatMemoryCacheSim(chatId, {
    messages: [{ id: '1', role: 'user', content: 'hello' }],
    cloudUpdatedAt: '2026-09-26T18:02:00.000Z',
    hasMore: false,
    oldestPosition: 0,
    modelId: 'chat', // Should be rejected as a model ID
  });

  cached = cache.get(chatId);
  assert.equal(cached?.modelId, 'sonar', 'Generic mode string "chat" must not overwrite real modelId');

  // 4. If state has no modelId but sidebarMeta has one, it falls back to sidebarMeta
  setChatMemoryCacheSim('chat-with-meta', {
    messages: [{ id: '1', role: 'user', content: 'hello' }],
    cloudUpdatedAt: '2026-09-26T18:00:00.000Z',
    hasMore: false,
    oldestPosition: 0,
  });

  const metaCached = cache.get('chat-with-meta');
  assert.equal(metaCached?.modelId, 'sonar-pro', 'Should resolve modelId from sidebarMeta when state has none');
});

test('memory-cache.ts implementation safeguards', () => {
  const memCachePath = join(process.cwd(), 'lib/chats/memory-cache.ts');
  const memCacheSource = readFileSync(memCachePath, 'utf8');

  assert.ok(
    memCacheSource.includes('export function getChatModelId'),
    'memory-cache.ts must export getChatModelId helper'
  );

  assert.ok(
    memCacheSource.includes('resolveChatModelId'),
    'memory-cache.ts must resolve modelId through the shared precedence helper'
  );

  // The mode-string filter moved into the shared helper; model-selection.test.mjs
  // asserts that behaviour directly for every mode string.
  const resolverSource = readFileSync(join(process.cwd(), 'lib/chats/model-selection.ts'), 'utf8');
  assert.ok(
    resolverSource.includes("'chat'") && resolverSource.includes("'search'") && resolverSource.includes("'research'"),
    'model-selection.ts must still recognise generic mode strings'
  );

  assert.ok(
    memCacheSource.includes('db.chats.update(cid, { modelMode: resolvedModelId })'),
    'prewarmChatMemoryCache must self-heal corrupted or stale Dexie records in the background'
  );
});

test('use-chat-history-state safeguards: never store generic mode string as modelMode in Dexie', () => {
  const hookPath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts');
  const hookSource = readFileSync(hookPath, 'utf8');

  // Must NOT assign sidebarMeta?.mode to modelMode in db.chats.put
  assert.ok(
    !hookSource.includes('modelMode: sidebarMeta?.mode'),
    'use-chat-history-state.ts must NOT assign sidebarMeta?.mode into modelMode'
  );

  // Must use resolvedModel with isRealModelId
  assert.ok(
    hookSource.includes('modelMode: resolvedModel'),
    'use-chat-history-state.ts must assign resolvedModel into db.chats.put'
  );

  assert.ok(
    hookSource.includes('isRealModelId'),
    'use-chat-history-state.ts must guard model restoration using isRealModelId'
  );
});

test('page.tsx safeguards: chat switching synchronously updates selectedModelId', () => {
  const pagePath = join(process.cwd(), 'app/(main)/chat/[[...chatId]]/page.tsx');
  const pageSource = readFileSync(pagePath, 'utf8');

  assert.ok(
    pageSource.includes('getChatModelId(chatId)'),
    'page.tsx must use getChatModelId to resolve the active chat model'
  );

  assert.ok(
    pageSource.includes('getChatModelId(id)'),
    'selectChat in page.tsx must use getChatModelId to immediately switch model on pushState'
  );

  assert.ok(
    pageSource.includes('handleModelSelect'),
    'page.tsx must provide handleModelSelect to record user selections'
  );
});
