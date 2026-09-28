import test from 'node:test';
import assert from 'node:assert/strict';

function mapToCommandPaletteChat(item) {
  return {
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : new Date(item.createdAt).getTime(),
    id: item.id,
    modelMode: item.modelId || item.mode || 'chat',
    parentChatId: item.parentChatId ?? null,
    title: item.title,
    updatedAt: item.updatedAt
      ? typeof item.updatedAt === 'number'
        ? item.updatedAt
        : new Date(item.updatedAt).getTime()
      : undefined,
  };
}

function resolveInitialChats(inMemorySnapshot, sessionStorageData) {
  if (inMemorySnapshot?.chats && inMemorySnapshot.chats.length > 0) {
    return inMemorySnapshot.chats.map(mapToCommandPaletteChat);
  }
  if (sessionStorageData && sessionStorageData.length > 0) {
    return sessionStorageData.map(mapToCommandPaletteChat);
  }
  return [];
}

test('Command Palette Cache Priming: synchronous resolution from in-memory snapshot', () => {
  const inMemory = {
    chats: [
      {
        id: 'chat-1',
        title: 'DeepMind Gemini 4 Timeline',
        modelId: 'gemini-2.5-flash',
        mode: 'chat',
        parentChatId: null,
        createdAt: '2026-09-24T16:00:00.000Z',
        updatedAt: '2026-09-24T16:30:00.000Z',
      },
      {
        id: 'chat-2',
        title: 'Attention Paper Authors Updates',
        modelId: 'sonar-pro',
        mode: 'search',
        parentChatId: 'chat-1',
        createdAt: '2026-09-24T15:00:00.000Z',
        updatedAt: '2026-09-24T15:45:00.000Z',
      },
    ],
  };

  const initialChats = resolveInitialChats(inMemory, null);
  assert.equal(initialChats.length, 2);
  assert.equal(initialChats[0].id, 'chat-1');
  assert.equal(initialChats[0].title, 'DeepMind Gemini 4 Timeline');
  assert.equal(initialChats[0].modelMode, 'gemini-2.5-flash');
  assert.equal(initialChats[1].parentChatId, 'chat-1');
});

test('Command Palette Cache Priming: fallback to sessionStorage on cold app reload', () => {
  const sessionStorageChats = [
    {
      id: 'chat-cached',
      title: 'Cached Reload Thread',
      modelId: 'gemini-2.5-pro',
      mode: 'chat',
      createdAt: '2026-09-24T14:00:00.000Z',
      updatedAt: '2026-09-24T14:10:00.000Z',
    },
  ];

  const initialChats = resolveInitialChats({ chats: undefined }, sessionStorageChats);
  assert.equal(initialChats.length, 1);
  assert.equal(initialChats[0].id, 'chat-cached');
  assert.equal(initialChats[0].title, 'Cached Reload Thread');
  assert.equal(initialChats[0].modelMode, 'gemini-2.5-pro');
});

test('Command Palette Reactive Store: preserves older chats when new chat is prepended', () => {
  const currentChats = [
    { id: 'chat-1', title: 'Existing 1', modelMode: 'chat', createdAt: 1000 },
    { id: 'chat-2', title: 'Existing 2', modelMode: 'chat', createdAt: 900 },
    { id: 'chat-3', title: 'Existing 3', modelMode: 'chat', createdAt: 800 },
  ];

  const sidebarUpdatedSnapshot = [
    { id: 'chat-new', title: 'Newly Created Thread', modelId: 'sonar', createdAt: '2026-09-24T17:00:00.000Z' },
    { id: 'chat-1', title: 'Existing 1 Updated', modelId: 'sonar', createdAt: '2026-09-24T16:00:00.000Z' },
  ];

  const sidebarMapped = sidebarUpdatedSnapshot.map(mapToCommandPaletteChat);
  const sidebarIds = new Set(sidebarMapped.map((c) => c.id));
  const preservedOlder = currentChats.filter((c) => !sidebarIds.has(c.id));
  const merged = [...sidebarMapped, ...preservedOlder];

  assert.equal(merged.length, 4);
  assert.equal(merged[0].id, 'chat-new');
  assert.equal(merged[1].id, 'chat-1');
  assert.equal(merged[1].title, 'Existing 1 Updated');
  assert.equal(merged[2].id, 'chat-2');
  assert.equal(merged[3].id, 'chat-3');
});

test('Command Palette Hybrid Search: merges older server matches with local matches without duplication', () => {
  const localMatches = [
    { id: 'chat-recent', title: 'Recent Research Project', updatedAt: 2000, createdAt: 2000 },
  ];

  // Server returns both the recent project and an older match from 6 months ago
  const serverResults = [
    { id: 'chat-recent', title: 'Recent Research Project', updatedAt: 2000, createdAt: 2000 },
    { id: 'chat-old-6-months', title: 'Old Research Project', updatedAt: 500, createdAt: 500 },
  ];

  const existingIds = new Set(localMatches.map((c) => c.id));
  const newMatches = serverResults.filter((c) => !existingIds.has(c.id));
  const merged = [...localMatches, ...newMatches].sort((a, b) => {
    const timeA = a.updatedAt ?? a.createdAt;
    const timeB = b.updatedAt ?? b.createdAt;
    return timeB - timeA;
  });

  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'chat-recent');
  assert.equal(merged[1].id, 'chat-old-6-months');
  assert.equal(merged[1].title, 'Old Research Project');
});

test('Command Palette UI: shows searching loader in open body space instead of premature empty state', () => {
  const getBodyDisplayState = (flatItemsCount, isSearchingServer) => {
    if (flatItemsCount === 0) {
      return isSearchingServer ? 'searching' : 'empty';
    }
    return 'results';
  };

  // When typing a query with no instant local matches while cloud search is in-flight:
  assert.equal(
    getBodyDisplayState(0, true),
    'searching',
    'Body must show searching state with spinner in open space instead of claiming no matching chats',
  );

  // When cloud search completes with 0 results:
  assert.equal(
    getBodyDisplayState(0, false),
    'empty',
    'Body must show empty state only after server search completes',
  );

  // When results exist:
  assert.equal(
    getBodyDisplayState(3, true),
    'results',
    'Body shows results when items match',
  );
});

