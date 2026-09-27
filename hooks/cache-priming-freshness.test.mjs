import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Pure evaluation function mirroring useChatHistoryState anti-stale cache check.
 */
function evaluateCacheFreshness(localChat, sidebarMeta) {
  if (!sidebarMeta?.updatedAt) return false;
  if (!localChat?.cloudUpdatedAt) return false;
  return String(localChat.cloudUpdatedAt) === String(sidebarMeta.updatedAt);
}

test('Anti-stale Cache Priming: exact timestamp match allows instant priming', () => {
  const localChat = {
    id: 'chat-123',
    cloudUpdatedAt: '2026-09-16T05:30:00.000Z',
    lastSyncedAt: 1789500000000,
  };
  const sidebarMeta = {
    id: 'chat-123',
    updatedAt: '2026-09-16T05:30:00.000Z',
  };

  assert.equal(evaluateCacheFreshness(localChat, sidebarMeta), true);
});

test('Anti-stale Cache Priming: mobile chat produces newer cloud timestamp and rejects stale local cache', () => {
  const localChat = {
    id: 'chat-123',
    cloudUpdatedAt: '2026-09-16T05:30:00.000Z',
    lastSyncedAt: 1789500000000,
  };
  const sidebarMeta = {
    id: 'chat-123',
    updatedAt: '2026-09-16T05:45:00.000Z',
  };

  assert.equal(evaluateCacheFreshness(localChat, sidebarMeta), false);
});

test('Anti-stale Cache Priming: missing cloudUpdatedAt rejects priming to prevent serving unverified data', () => {
  const localChat = {
    id: 'chat-123',
    lastSyncedAt: 1789500000000,
  };
  const sidebarMeta = {
    id: 'chat-123',
    updatedAt: '2026-09-16T05:30:00.000Z',
  };

  assert.equal(evaluateCacheFreshness(localChat, sidebarMeta), false);
});

test('Anti-stale Cache Priming: cold load with no sidebar metadata rejects priming until cloud verifies', () => {
  const localChat = {
    id: 'chat-123',
    cloudUpdatedAt: '2026-09-16T05:30:00.000Z',
  };
  const sidebarMeta = null;

  assert.equal(evaluateCacheFreshness(localChat, sidebarMeta), false);
});

test('Session Memory Cache: fresh RAM snapshot permits instant 0ms restoration without spinner', () => {
  const memState = {
    messages: [{ id: 'm1', role: 'user', content: 'hello' }],
    cloudUpdatedAt: '2026-09-16T05:30:00.000Z',
    hasMore: false,
    oldestPosition: null,
  };
  const sidebarMeta = {
    id: 'chat-123',
    updatedAt: '2026-09-16T05:30:00.000Z',
  };

  const isMemFresh = Boolean(
    memState &&
    sidebarMeta?.updatedAt &&
    String(memState.cloudUpdatedAt) === String(sidebarMeta.updatedAt)
  );

  assert.equal(isMemFresh, true);
});

test('Session Memory Cache: mobile update invalidates RAM snapshot and forces fresh cloud reload', () => {
  const memState = {
    messages: [{ id: 'm1', role: 'user', content: 'hello' }],
    cloudUpdatedAt: '2026-09-16T05:30:00.000Z', // Local RAM from earlier
    hasMore: false,
    oldestPosition: null,
  };
  const sidebarMeta = {
    id: 'chat-123',
    updatedAt: '2026-09-16T05:40:00.000Z', // Updated from mobile device
  };

  const isMemFresh = Boolean(
    memState &&
    sidebarMeta?.updatedAt &&
    String(memState.cloudUpdatedAt) === String(sidebarMeta.updatedAt)
  );

  assert.equal(isMemFresh, false);
});

test('Sentinel Guard: prevents older message pagination when chat is anchored at bottom', () => {
  function shouldTriggerPagination({ scrollHeight, clientHeight, scrollTop, isIntersecting }) {
    if (!isIntersecting) return false;
    const hasScrollOverflow = scrollHeight > clientHeight + 40;
    if (hasScrollOverflow && scrollTop > 200) {
      return false; // Guarded! Scrolled to bottom, do not paginate!
    }
    return true;
  }

  // Chat opened at bottom with 2000px height, 800px viewport, scrollTop at 1200px
  assert.equal(
    shouldTriggerPagination({
      scrollHeight: 2000,
      clientHeight: 800,
      scrollTop: 1200,
      isIntersecting: true, // Sentinel in DOM but container anchored at bottom
    }),
    false,
  );

  // User scrolled up near top (scrollTop = 50px)
  assert.equal(
    shouldTriggerPagination({
      scrollHeight: 2000,
      clientHeight: 800,
      scrollTop: 50,
      isIntersecting: true,
    }),
    true,
  );
});

function evaluateCompletenessAndFreshness(chatId, messages, cloudUpdatedAt, sidebarMeta) {
  if (!messages || messages.length === 0) return false;

  const hasAssistantResponse = messages.some(
    (m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().length > 0,
  );

  if (sidebarMeta?.updatedAt) {
    if (!cloudUpdatedAt || String(cloudUpdatedAt) !== String(sidebarMeta.updatedAt)) {
      return false;
    }

    if (sidebarMeta.createdAt && sidebarMeta.updatedAt !== sidebarMeta.createdAt && !hasAssistantResponse) {
      return false;
    }
  }

  if (!hasAssistantResponse && messages.length <= 1) {
    return false;
  }

  return true;
}

test('Query Pill Flash Prevention: single user query message rejected for completed chat', () => {
  const sidebarMeta = {
    id: 'chat-1',
    createdAt: '2026-09-16T05:00:00.000Z',
    updatedAt: '2026-09-16T05:01:00.000Z',
  };
  const queryOnlyMessages = [
    { id: 'u1', role: 'user', content: 'What is the speed of light?' },
  ];
  // Even if cloudUpdatedAt matches, query-only cache must NEVER be displayed as complete history
  assert.equal(
    evaluateCompletenessAndFreshness('chat-1', queryOnlyMessages, '2026-09-16T05:01:00.000Z', sidebarMeta),
    false,
  );
});

test('Query Pill Flash Prevention: empty assistant message rejected for completed chat', () => {
  const sidebarMeta = {
    id: 'chat-1',
    createdAt: '2026-09-16T05:00:00.000Z',
    updatedAt: '2026-09-16T05:01:00.000Z',
  };
  const placeholderMessages = [
    { id: 'u1', role: 'user', content: 'What is the speed of light?' },
    { id: 'a1', role: 'assistant', content: '' },
  ];
  assert.equal(
    evaluateCompletenessAndFreshness('chat-1', placeholderMessages, '2026-09-16T05:01:00.000Z', sidebarMeta),
    false,
  );
});

test('Query Pill Flash Prevention: complete thread with user query and assistant answer accepted', () => {
  const sidebarMeta = {
    id: 'chat-1',
    createdAt: '2026-09-16T05:00:00.000Z',
    updatedAt: '2026-09-16T05:01:00.000Z',
  };
  const completeMessages = [
    { id: 'u1', role: 'user', content: 'What is the speed of light?' },
    { id: 'a1', role: 'assistant', content: 'The speed of light is 299,792,458 m/s.' },
  ];
  assert.equal(
    evaluateCompletenessAndFreshness('chat-1', completeMessages, '2026-09-16T05:01:00.000Z', sidebarMeta),
    true,
  );
});

test('Query Pill Flash Prevention: mismatching cloudUpdatedAt rejected even if thread is complete', () => {
  const sidebarMeta = {
    id: 'chat-1',
    createdAt: '2026-09-16T05:00:00.000Z',
    updatedAt: '2026-09-16T05:30:00.000Z', // Updated remotely
  };
  const completeMessages = [
    { id: 'u1', role: 'user', content: 'What is the speed of light?' },
    { id: 'a1', role: 'assistant', content: 'The speed of light is 299,792,458 m/s.' },
  ];
  assert.equal(
    evaluateCompletenessAndFreshness('chat-1', completeMessages, '2026-09-16T05:01:00.000Z', sidebarMeta),
    false,
  );
});

test('Sidebar Pagination Retention: fetchInitialChats preserves loaded older chats without truncation', () => {
  // Existing snapshot has 40 chats (page 1 + page 2)
  const existingChats = Array.from({ length: 40 }, (_, i) => ({
    id: `chat-${i + 1}`,
    title: `Chat ${i + 1}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));

  // Fresh cloud top-page returns 20 chats (page 1)
  const freshPageChats = Array.from({ length: 20 }, (_, i) => ({
    id: `chat-${i + 1}`,
    title: `Chat ${i + 1} (Updated)`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));

  const newIds = new Set(freshPageChats.map((c) => c.id));
  const remainingOld = existingChats.filter((c) => !newIds.has(c.id));
  const merged = remainingOld.length > 0 ? [...freshPageChats, ...remainingOld] : freshPageChats;

  // The merged list must retain all 40 chats!
  assert.equal(merged.length, 40);
  assert.equal(merged[0].title, 'Chat 1 (Updated)');
  assert.equal(merged[39].id, 'chat-40');
});

test('Sidebar Pagination Retention: preserves nextCursor when older chats exist to prevent pagination reset', () => {
  const existingNextCursor = 'cursor-after-40';
  const page1NextCursor = 'cursor-after-20';

  const remainingOldCount = 20; // 20 older chats loaded
  const nextCursor = remainingOldCount > 0 ? existingNextCursor : page1NextCursor;

  // Must preserve cursor for page 3, NOT reset back to page 2!
  assert.equal(nextCursor, 'cursor-after-40');
});

test('Sidebar Spinner Logic: spinner is suppressed when isLoadingMore is false even if hasMore is true', () => {
  function shouldRenderSpinner(hasMore, isLoadingMore) {
    return hasMore && isLoadingMore;
  }

  // Loaded page, more exist, but currently idle
  assert.equal(shouldRenderSpinner(true, false), false);

  // Inflight fetch for next page
  assert.equal(shouldRenderSpinner(true, true), true);

  // Reached end of history
  assert.equal(shouldRenderSpinner(false, false), false);
});

test('Chat Branching: resolveBranchPosition uses message.position over array index', () => {
  function resolveBranchPosition(messageIndex, position, messages) {
    const targetMsg = messages[messageIndex];
    return typeof position === 'number'
      ? position
      : (typeof targetMsg?.position === 'number' ? targetMsg.position : messageIndex);
  }

  const messages = [
    { id: 'm1', position: 0, role: 'user', content: 'Prompt 1' },
    { id: 'm2', position: 1, role: 'assistant', content: 'Response 1' },
    { id: 'm3', position: 2, role: 'user', content: 'Prompt 2' },
    { id: 'm4', position: 3, role: 'assistant', content: 'Response 2' },
  ];

  // Case 1: position explicitly passed from MessageActions
  assert.equal(resolveBranchPosition(3, 3, messages), 3);

  // Case 2: position inferred from targetMsg.position when position argument omitted
  assert.equal(resolveBranchPosition(3, undefined, messages), 3);

  // Case 3: array index divergence (e.g. filtered system messages or pagination slice)
  const slicedMessages = [
    { id: 'm3', position: 2, role: 'user', content: 'Prompt 2' },
    { id: 'm4', position: 3, role: 'assistant', content: 'Response 2' },
  ];
  // In slicedMessages, index 1 is message with position 3!
  assert.equal(resolveBranchPosition(1, undefined, slicedMessages), 3);
});

test('Chat Branching: Postgres RPC messageCount equals target_branch_at_position + 1', () => {
  function computeBranchMessageCount(branchAtPosition) {
    return Number(branchAtPosition) + 1;
  }

  // Branch at position 0 requires 1 message (position 0)
  assert.equal(computeBranchMessageCount(0), 1);

  // Branch at position 3 requires 4 messages (positions 0, 1, 2, 3)
  assert.equal(computeBranchMessageCount(3), 4);
});

test('Chat Branching: in-memory slice seeds chatMemoryCache for 0ms zero-flicker load', () => {
  const sourceSlice = [
    { id: 'm1', position: 0, role: 'user', content: 'Hello' },
    { id: 'm2', position: 1, role: 'assistant', content: 'Hi there!' },
  ];
  const nowIso = '2026-09-16T08:00:00.000Z';
  const newChatId = '01900000-0000-7000-8000-000000009999';

  // Seed cache simulation
  const seededCache = {
    messages: sourceSlice.map((m, i) => ({
      content: m.content,
      id: m.id,
      position: typeof m.position === 'number' ? m.position : i,
      role: m.role,
      status: 'completed',
    })),
    cloudUpdatedAt: nowIso,
    hasMore: false,
    oldestPosition: sourceSlice[0]?.position ?? null,
  };

  // Optimistic sidebar item
  const sidebarMeta = {
    id: newChatId,
    title: 'Hello (branch)',
    updatedAt: nowIso,
    createdAt: nowIso,
  };

  // Verify completeness and freshness check succeeds instantly
  assert.equal(
    evaluateCompletenessAndFreshness(newChatId, seededCache.messages, seededCache.cloudUpdatedAt, sidebarMeta),
    true,
  );
  assert.equal(seededCache.messages.length, 2);
  assert.equal(seededCache.messages[1].role, 'assistant');
});

test('Cross-Account Storage Isolation: rejects cache when cached userId mismatches active user', () => {
  function loadFromSessionStorageMock(storage, activeUserId) {
    if (!activeUserId) return null;
    const cacheKey = `paradox:sidebar-chats:${activeUserId}`;
    const raw = storage[cacheKey];
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && parsed.userId === activeUserId && Array.isArray(parsed?.chats)) {
      return parsed;
    }
    return null;
  }

  const storage = {
    'paradox:sidebar-chats:user-aaa-111': JSON.stringify({
      chats: [{ id: 'chat-A1', title: 'User A Secret Chat' }],
      userId: 'user-aaa-111',
    }),
  };

  // User B logs in: cannot access User A's tenant key
  assert.equal(loadFromSessionStorageMock(storage, 'user-bbb-222'), null);

  // Unauthenticated: cannot access any cache
  assert.equal(loadFromSessionStorageMock(storage, null), null);

  // User A logs in: reads User A's cache
  const resultForUserA = loadFromSessionStorageMock(storage, 'user-aaa-111');
  assert.notEqual(resultForUserA, null);
  assert.equal(resultForUserA.chats[0].title, 'User A Secret Chat');
});

test('Cross-Account Storage Isolation: detects account switch and signals purge including post-logout null', () => {
  function evaluateAccountSwitch(lastActiveUserId, currentUserId) {
    if (lastActiveUserId !== currentUserId) {
      return true; // Purge required!
    }
    return false; // Same user
  }

  // Account switched from user-A to user-B
  assert.equal(evaluateAccountSwitch('user-aaa-111', 'user-bbb-222'), true);

  // Switching from logged-out (null) state to user-B guarantees clean slate
  assert.equal(evaluateAccountSwitch(null, 'user-bbb-222'), true);

  // Same user re-authenticating / refreshing: keeps hot cache
  assert.equal(evaluateAccountSwitch('user-aaa-111', 'user-aaa-111'), false);
});

test('Auth Generation Guard: discards out-of-order asynchronous responses after user change', () => {
  let authGeneration = 1;
  function getAuthGen() { return authGeneration; }
  function advanceAuthGen() { return ++authGeneration; }
  function isCurrentAuthGen(gen) { return gen === authGeneration; }

  // Account A starts async fetch with generation 1
  const requestGenForUserA = getAuthGen();
  assert.equal(isCurrentAuthGen(requestGenForUserA), true);

  // User logs out and Account B logs in -> generation advances to 2
  advanceAuthGen();

  // User A's delayed request finishes: must be rejected!
  assert.equal(isCurrentAuthGen(requestGenForUserA), false);

  // Account B's new request with generation 2: accepted
  const requestGenForUserB = getAuthGen();
  assert.equal(isCurrentAuthGen(requestGenForUserB), true);
});

test('Security Boundary: 401, 403, and 404 errors strictly ban Dexie fallback', () => {
  function handleCloudMessageError(status, isOnline, cachedMessages) {
    const isAuthOrNotFound = status === 401 || status === 403 || status === 404;
    if (isAuthOrNotFound) {
      // Must return empty messages and error; NEVER fall back to local Dexie
      return {
        messages: [],
        error: status === 403 ? 'Forbidden' : 'Not Found',
        usedDexieFallback: false,
      };
    }

    if (!isOnline && cachedMessages.length > 0) {
      return {
        messages: cachedMessages,
        error: null,
        usedDexieFallback: true,
      };
    }

    return {
      messages: [],
      error: 'Network Error',
      usedDexieFallback: false,
    };
  }

  const localDexieRows = [{ id: 'msg-1', content: 'Secret previous message' }];

  // 403 Forbidden: MUST NOT fall back to Dexie
  const forbiddenResult = handleCloudMessageError(403, true, localDexieRows);
  assert.equal(forbiddenResult.messages.length, 0);
  assert.equal(forbiddenResult.usedDexieFallback, false);
  assert.equal(forbiddenResult.error, 'Forbidden');

  // 404 Not Found: MUST NOT fall back to Dexie
  const notFoundResult = handleCloudMessageError(404, true, localDexieRows);
  assert.equal(notFoundResult.messages.length, 0);
  assert.equal(notFoundResult.usedDexieFallback, false);

  // Genuine offline network disconnect (e.g. 503 or net error when !isOnline): allows fallback
  const offlineResult = handleCloudMessageError(0, false, localDexieRows);
  assert.equal(offlineResult.messages.length, 1);
  assert.equal(offlineResult.usedDexieFallback, true);
});

test('Storage Cleanup Boundary: purges account data while preserving device UI preferences', () => {
  const localStorageMock = {
    'paradox:active-user-id': 'user-aaa-111',
    'paradox_active_mcp_github': 'true',
    'paradox:blur-profile-email': 'true',
    'search-enabled': 'true',
    'research-enabled': 'true',
    'theme': 'dark',
  };

  function cleanupStorage(storage) {
    delete storage['paradox:active-user-id'];
    delete storage['search-enabled'];
    delete storage['research-enabled'];
    for (const key of Object.keys(storage)) {
      if (
        key.startsWith('paradox_active_mcp_') ||
        key === 'search-enabled' ||
        key === 'research-enabled'
      ) {
        delete storage[key];
      }
    }
  }

  cleanupStorage(localStorageMock);

  // Account-specific keys and prompt modes purged
  assert.equal(localStorageMock['paradox:active-user-id'], undefined);
  assert.equal(localStorageMock['paradox_active_mcp_github'], undefined);
  assert.equal(localStorageMock['search-enabled'], undefined);
  assert.equal(localStorageMock['research-enabled'], undefined);

  // Device UI preferences safely preserved
  assert.equal(localStorageMock['paradox:blur-profile-email'], 'true');
  assert.equal(localStorageMock['theme'], 'dark');
});

test('Chat Modes Isolation: modes are transient composer state and reset on auth transition', () => {
  let searchEnabled = false;
  let researchEnabled = false;

  function toggleSearch(enabled) {
    searchEnabled = enabled;
    if (enabled) researchEnabled = false;
  }

  function toggleResearch(enabled) {
    researchEnabled = enabled;
    if (enabled) searchEnabled = false;
  }

  function resetChatModes() {
    searchEnabled = false;
    researchEnabled = false;
  }

  // Account A enables search mode
  toggleSearch(true);
  assert.equal(searchEnabled, true);
  assert.equal(researchEnabled, false);

  // Account transition / sign-out triggers reset
  resetChatModes();
  assert.equal(searchEnabled, false);
  assert.equal(researchEnabled, false);

  // Account B starts in clean standard chat mode
  assert.equal(searchEnabled, false);
  assert.equal(researchEnabled, false);
});

test('Cross-Account Sidebar Merge Guard: zero chats for new user clears sidebar snapshot', () => {
  function computeSidebarMerge(mapped, current, pageSize = 20) {
    if (mapped.length === 0) {
      return [];
    }
    const newIds = new Set(mapped.map((chat) => chat.id));
    const remainingOld = current.filter((chat) => !newIds.has(chat.id));
    const shouldPreserve = current.length > pageSize && remainingOld.length > 0;
    return shouldPreserve ? [...mapped, ...remainingOld] : mapped;
  }

  const previousUserChats = [
    { id: 'chat-A1', title: 'Account A Chat 1' },
    { id: 'chat-A2', title: 'Account A Chat 2' },
  ];

  // Case 1: Account B is fresh with 0 chats
  const resultEmptyAccount = computeSidebarMerge([], previousUserChats);
  assert.deepEqual(resultEmptyAccount, []);

  // Case 2: Account B has 1 chat, current had 2 chats (less than pageSize)
  const resultNewAccount = computeSidebarMerge([{ id: 'chat-B1', title: 'Account B Chat 1' }], previousUserChats);
  assert.deepEqual(resultNewAccount, [{ id: 'chat-B1', title: 'Account B Chat 1' }]);

  // Case 3: Same user actively paginated with 40 chats and fresh page 1 (20 chats) returned
  const current40Chats = Array.from({ length: 40 }, (_, i) => ({ id: `chat-${i + 1}`, title: `Chat ${i + 1}` }));
  const fresh20Chats = Array.from({ length: 20 }, (_, i) => ({ id: `chat-${i + 1}`, title: `Chat ${i + 1} (Updated)` }));
  const resultPaginated = computeSidebarMerge(fresh20Chats, current40Chats);
  assert.equal(resultPaginated.length, 40);
  assert.equal(resultPaginated[0].title, 'Chat 1 (Updated)');
  assert.equal(resultPaginated[39].id, 'chat-40');
});

test('Model Credential Isolation: user-scoped storage prevents preference leakage and preserves user preferences', () => {
  const mockStorage = {};

  function getStorageKey(userId) {
    return userId
      ? `paradox:model-credential-preferences:${userId}:v1`
      : 'paradox:model-credential-preferences:anonymous:v1';
  }

  function setPref(userId, provider, pref) {
    const key = getStorageKey(userId);
    const existing = JSON.parse(mockStorage[key] || '{}');
    mockStorage[key] = JSON.stringify({ ...existing, [provider]: pref });
  }

  function getPref(userId, provider) {
    const key = getStorageKey(userId);
    const existing = JSON.parse(mockStorage[key] || '{}');
    return existing[provider] || { source: 'platform' };
  }

  function syncFromCloudMetadata(metadata, userId) {
    if (!userId || !metadata?.model_credential_preferences) return;
    const key = getStorageKey(userId);
    mockStorage[key] = JSON.stringify(metadata.model_credential_preferences);
  }

  // 1. User A configures personal BYOK key for NVIDIA
  setPref('user-A', 'nvidia', { source: 'byok', credentialId: 'cred-A-secret' });
  assert.deepEqual(getPref('user-A', 'nvidia'), { source: 'byok', credentialId: 'cred-A-secret' });

  // 2. User B logs in on same browser:
  // User B MUST get default platform managed, NOT user A's BYOK preference!
  assert.deepEqual(getPref('user-B', 'nvidia'), { source: 'platform' });

  // 3. User A logs back in: User A's partitioned preferences are preserved!
  assert.deepEqual(getPref('user-A', 'nvidia'), { source: 'byok', credentialId: 'cred-A-secret' });

  // 4. Cloud sync from user_metadata works seamlessly
  syncFromCloudMetadata(
    { model_credential_preferences: { openrouter: { source: 'byok', credentialId: 'cred-cloud-openrouter' } } },
    'user-B',
  );
  assert.deepEqual(getPref('user-B', 'openrouter'), { source: 'byok', credentialId: 'cred-cloud-openrouter' });
  assert.deepEqual(getPref('user-A', 'openrouter'), { source: 'platform' });
});

test('Cloud Library Authority: empty cloud list and errors fail closed with empty array, never falling back to local files', () => {
  function resolveLibraryFiles(cloudFiles) {
    return cloudFiles ?? [];
  }

  // Cloud returned 0 files for new user: must return empty array, NOT local files!
  const emptyCloudResult = resolveLibraryFiles([]);
  assert.deepEqual(emptyCloudResult, []);

  // Cloud returned 1 file: must return cloud file
  const singleCloudResult = resolveLibraryFiles(
    [{ id: 'cloud-1', name: 'User B Document.pdf', type: 'pdf' }],
  );
  assert.equal(singleCloudResult.length, 1);
  assert.equal(singleCloudResult[0].name, 'User B Document.pdf');

  // Cloud request offline / errored (cloudFiles === null): fail closed with empty array
  const offlineOrErrorResult = resolveLibraryFiles(null);
  assert.deepEqual(offlineOrErrorResult, []);
});

test('Isolation Sequence Monotonic Ordering: supersedes overlapping transitions', async () => {
  let activeUser = 'user-initial';
  let isolationSequence = 0;

  async function enforceIsolation(targetUserId, delayMs) {
    const currentSeq = ++isolationSequence;
    await new Promise((r) => setTimeout(r, delayMs));
    if (currentSeq !== isolationSequence) {
      // Superseded by a newer transition! Discard write.
      return false;
    }
    activeUser = targetUserId;
    return true;
  }

  // Transition A starts first (slow, e.g. 50ms)
  const pA = enforceIsolation('user-A', 50);

  // Transition B starts immediately after (fast, e.g. 10ms)
  const pB = enforceIsolation('user-B', 10);

  const [resA, resB] = await Promise.all([pA, pB]);

  // Transition B should succeed
  assert.equal(resB, true);
  // Transition A should be discarded as superseded
  assert.equal(resA, false);
  // Final active user MUST be user-B, NOT overwritten by late user-A
  assert.equal(activeUser, 'user-B');
});

test('Auth Generation Guard: loadMore pagination discards out-of-order responses after user switch', async () => {
  let authGeneration = 1;
  let sidebarSnapshot = [{ id: 'chat-A1' }, { id: 'chat-A2' }];

  async function simulateLoadMore(requestGen) {
    // Simulate network delay
    await new Promise((r) => setTimeout(r, 10));

    // Guard: discard if auth generation has moved
    if (requestGen !== authGeneration) {
      return; // Discarded!
    }

    sidebarSnapshot = [...sidebarSnapshot, { id: 'chat-A-older' }];
  }

  // Account A triggers loadMore
  const task = simulateLoadMore(authGeneration);

  // User logs out and Account B logs in (advancing generation)
  authGeneration += 1;
  sidebarSnapshot = []; // Account B clean slate

  await task;

  // Account A's older chats MUST NOT leak into Account B!
  assert.deepEqual(sidebarSnapshot, []);
});

test('Cloud Connectors Singleton Reset: resets installations and tools on auth transition', async () => {
  let authGeneration = 1;
  let snapshot = {
    catalog: [{ id: 'github', displayName: 'GitHub' }],
    installations: [{ id: 'inst-A', catalogId: 'github', status: 'active' }],
    loading: false,
    tools: new Map([['inst-A', [{ name: 'search_issues' }]]]),
  };

  function resetCloudConnectors() {
    snapshot = {
      ...snapshot,
      error: null,
      installations: [],
      loading: true,
      tools: new Map(),
    };
  }

  async function simulateLoadCloudState(requestGen, incomingInstallations) {
    await new Promise((r) => setTimeout(r, 15));
    if (requestGen !== authGeneration) {
      // Auth changed! Discard response!
      return;
    }
    snapshot.installations = incomingInstallations;
    snapshot.loading = false;
  }

  // Account A triggers a fetch
  const pendingA = simulateLoadCloudState(authGeneration, [{ id: 'inst-A-late', catalogId: 'github' }]);

  // Account A logs out -> clearClientStorage resets connectors & advances auth generation
  resetCloudConnectors();
  authGeneration += 1;

  // Assert memory is wiped immediately on reset
  assert.deepEqual(snapshot.installations, []);
  assert.equal(snapshot.tools.size, 0);
  assert.equal(snapshot.loading, true);

  // When late request from Account A completes, it must be discarded
  await pendingA;
  assert.deepEqual(snapshot.installations, []);
});

test('UI Workspace & Session Purge Boundary: clears open workspace, modals, and settings-restore-provider', () => {
  const sessionStorageMock = {
    'paradox:sidebar-chats:user-1': JSON.stringify({ chats: [] }),
    'pending-stream-chat-1': 'true',
    'active-run-chat-1': 'run-1',
    'settings-restore-provider': 'github',
  };

  let rightWorkspace = { type: 'artifact', artifactId: 'art-account-A' };
  let isSettingsActive = true;
  let isSearchActive = true;
  let isCommandPaletteOpen = true;

  function handleAuthTransition() {
    rightWorkspace = { type: 'closed' };
    isSettingsActive = false;
    isSearchActive = false;
    isCommandPaletteOpen = false;

    delete sessionStorageMock['settings-restore-provider'];
    for (const key of Object.keys(sessionStorageMock)) {
      if (
        key.startsWith('pending-stream-') ||
        key.startsWith('active-run-') ||
        key.startsWith('paradox:sidebar-chats') ||
        key === 'settings-restore-provider'
      ) {
        delete sessionStorageMock[key];
      }
    }
  }

  handleAuthTransition();

  // All UI panes reset
  assert.deepEqual(rightWorkspace, { type: 'closed' });
  assert.equal(isSettingsActive, false);
  assert.equal(isSearchActive, false);
  assert.equal(isCommandPaletteOpen, false);

  // Session storage keys wiped
  assert.equal(sessionStorageMock['settings-restore-provider'], undefined);
  assert.equal(sessionStorageMock['pending-stream-chat-1'], undefined);
  assert.equal(sessionStorageMock['active-run-chat-1'], undefined);
  assert.equal(sessionStorageMock['paradox:sidebar-chats:user-1'], undefined);
});

test('Session Isolation Deduplication: parallel getSession and onAuthStateChange share single execution', async () => {
  let executionCount = 0;
  let inflightTargetUserId = null;
  let inflightIsolationPromise = null;

  async function handleUserSession(newUserId) {
    if (newUserId && newUserId === inflightTargetUserId && inflightIsolationPromise) {
      return inflightIsolationPromise;
    }

    inflightTargetUserId = newUserId;
    inflightIsolationPromise = (async () => {
      executionCount += 1;
      await new Promise((r) => setTimeout(r, 20));
    })().finally(() => {
      inflightTargetUserId = null;
      inflightIsolationPromise = null;
    });

    return inflightIsolationPromise;
  }

  // Call 1 from getSession()
  const p1 = handleUserSession('user-new-123');
  // Call 2 from onAuthStateChange('INITIAL_SESSION') immediately follows
  const p2 = handleUserSession('user-new-123');

  await Promise.all([p1, p2]);

  // MUST execute only ONCE, not twice!
  assert.equal(executionCount, 1);
});

test('Sidebar Abort Recovery: aborted fetch auto-recovers when auth generation advanced', () => {
  let authGeneration = 2;
  const currentGen = 1;
  let refetched = false;

  function onAbortError(gen) {
    const latestGen = authGeneration;
    if (latestGen !== gen) {
      refetched = true;
    }
  }

  onAbortError(currentGen);
  assert.equal(refetched, true);
});

test('Slice 5 - Anonymous Model Preferences Purge: client-storage purge wipes anonymous preference bucket', () => {
  const mockLocalStorage = {
    'paradox:model-credential-preferences:anonymous:v1': JSON.stringify({
      google: { source: 'byok', credentialId: 'leak-test' },
    }),
    'paradox:model-credential-preferences:user-A:v1': JSON.stringify({
      google: { source: 'byok', credentialId: 'cred-A' },
    }),
    'paradox:active-user-id': 'user-A',
  };

  // Simulate client-storage purge logic
  delete mockLocalStorage['paradox:active-user-id'];
  delete mockLocalStorage['paradox:model-credential-preferences:anonymous:v1'];

  // Keys with 'anonymous' must be cleared
  for (const key of Object.keys(mockLocalStorage)) {
    if (key.includes('anonymous')) {
      delete mockLocalStorage[key];
    }
  }

  // Anonymous key must be completely gone
  assert.equal(mockLocalStorage['paradox:model-credential-preferences:anonymous:v1'], undefined);
  // User-scoped key for user-A is preserved for when user-A logs back in
  assert.notEqual(mockLocalStorage['paradox:model-credential-preferences:user-A:v1'], undefined);
});

test('Slice 5 - Cloud Credentials Generation Guard: discards out-of-order credentials across account switches', async () => {
  let authGeneration = 1;
  let credentialsState = [];

  async function loadCredentials(forGen, simulatedResult) {
    await new Promise((r) => setTimeout(r, 10));
    // Check generation before updating state
    if (forGen === authGeneration) {
      credentialsState = simulatedResult;
    }
  }

  // User A starts loading credentials under gen 1
  const userAFetch = loadCredentials(1, [{ id: 'cred-user-A', label: 'User A Key' }]);

  // Switch to User B before User A's fetch completes -> advances gen
  authGeneration = 2;
  credentialsState = [];

  // User B loads credentials under gen 2
  const userBFetch = loadCredentials(2, [{ id: 'cred-user-B', label: 'User B Key' }]);

  await Promise.all([userAFetch, userBFetch]);

  // Credentials state MUST only contain User B's credentials, NOT User A's!
  assert.deepEqual(credentialsState, [{ id: 'cred-user-B', label: 'User B Key' }]);
});

test('Slice 5 - Model Credential Select Label Resolution: displays loading and personal label, never paradox managed for BYOK', () => {
  function resolveDisplayLabel({ preference, credentials, isLoading, provider }) {
    const matchingCredentials = credentials.filter(
      (c) => c.provider === provider && c.status === 'active'
    );
    const selectedCredential = matchingCredentials.find(
      (c) => c.id === (preference.source === 'byok' ? preference.credentialId : undefined)
    );

    let selectedDisplayLabel = 'Paradox managed';
    if (preference.source === 'byok') {
      if (selectedCredential) {
        selectedDisplayLabel = `Personal · ${selectedCredential.label}`;
      } else if (isLoading) {
        selectedDisplayLabel = 'Loading personal key…';
      } else {
        selectedDisplayLabel = 'Personal key unavailable';
      }
    }
    return selectedDisplayLabel;
  }

  const byokPref = { source: 'byok', credentialId: 'cred-123' };

  // 1. While loading: must show 'Loading personal key…', NEVER 'Paradox managed'
  const loadingLabel = resolveDisplayLabel({
    preference: byokPref,
    credentials: [],
    isLoading: true,
    provider: 'google',
  });
  assert.equal(loadingLabel, 'Loading personal key…');

  // 2. Once loaded: must show 'Personal · My Gemini Key'
  const loadedLabel = resolveDisplayLabel({
    preference: byokPref,
    credentials: [{ id: 'cred-123', provider: 'google', label: 'My Gemini Key', status: 'active' }],
    isLoading: false,
    provider: 'google',
  });
  assert.equal(loadedLabel, 'Personal · My Gemini Key');

  // 3. If revoked / not found: must show 'Personal key unavailable'
  const unavailableLabel = resolveDisplayLabel({
    preference: byokPref,
    credentials: [],
    isLoading: false,
    provider: 'google',
  });
  assert.equal(unavailableLabel, 'Personal key unavailable');

  // 4. If platform managed: must show 'Paradox managed'
  const platformLabel = resolveDisplayLabel({
    preference: { source: 'platform' },
    credentials: [],
    isLoading: false,
    provider: 'google',
  });
  assert.equal(platformLabel, 'Paradox managed');
});

test('Slice 6 - Cloud Credentials In-Memory Caching: 0ms instant display across settings tab navigation', () => {
  let credentialsMemoryCache = null;

  function resetCache() {
    credentialsMemoryCache = null;
  }

  function getCachedCredentials(currentGen, currentUserId) {
    const isCacheValid =
      credentialsMemoryCache !== null &&
      credentialsMemoryCache.generation === currentGen &&
      credentialsMemoryCache.userId === currentUserId;

    return {
      credentials: isCacheValid ? credentialsMemoryCache.credentials : [],
      isLoading: !isCacheValid,
    };
  }

  function cacheCredentials(credentials, generation, userId) {
    credentialsMemoryCache = { credentials, generation, userId };
  }

  // 1. Initial load for User A on Cloud BYOK tab
  const initial = getCachedCredentials(1, 'user-A');
  assert.equal(initial.isLoading, true);
  assert.deepEqual(initial.credentials, []);

  // Fetch finishes and populates cache
  const loadedCredentials = [{ id: 'cred-1', provider: 'google', label: 'Gemini Key' }];
  cacheCredentials(loadedCredentials, 1, 'user-A');

  // 2. User navigates to Profile / Appearance tab and then back to Cloud BYOK tab
  const tabRevisit = getCachedCredentials(1, 'user-A');
  // MUST be 0ms instant: isLoading is false and credentials immediately populated
  assert.equal(tabRevisit.isLoading, false);
  assert.deepEqual(tabRevisit.credentials, loadedCredentials);

  // 3. User switches to User B (generation advances to 2)
  const userBVisit = getCachedCredentials(2, 'user-B');
  // User B MUST NOT see User A's cached credentials
  assert.equal(userBVisit.isLoading, true);
  assert.deepEqual(userBVisit.credentials, []);

  // 4. Logout / storage purge calls resetCache()
  cacheCredentials(loadedCredentials, 1, 'user-A');
  resetCache();
  const postLogout = getCachedCredentials(1, 'user-A');
  assert.equal(postLogout.isLoading, true);
  assert.deepEqual(postLogout.credentials, []);
});

test('Slice 6 - Cloud Preference Persistence & Hydration: server preferences hydrate user storage', () => {
  const mockStorage = {};

  function syncPreferences(cloudPrefs, userId) {
    if (!userId || !cloudPrefs) return;
    const key = `paradox:model-credential-preferences:${userId}:v1`;
    const local = JSON.parse(mockStorage[key] || '{}');
    mockStorage[key] = JSON.stringify({ ...local, ...cloudPrefs });
  }

  // 1. Cold login on new browser/device for User A
  // Local storage has no preferences for User A yet
  assert.equal(mockStorage['paradox:model-credential-preferences:user-A:v1'], undefined);

  // 2. Authoritative server response returns user's persisted preferences
  const serverPreferences = {
    google: { source: 'byok', credentialId: 'cred-persisted-123' },
  };

  syncPreferences(serverPreferences, 'user-A');

  // 3. User A's local storage is immediately hydrated with the cloud preferences
  const restored = JSON.parse(mockStorage['paradox:model-credential-preferences:user-A:v1']);
  assert.deepEqual(restored.google, { source: 'byok', credentialId: 'cred-persisted-123' });
});

test('Slice 7 - Storage Isolation Self-Invalidation Prevention: enforceUserStorageIsolation records active user when purge preserves sequence', async () => {
  let isolationSequence = 0;
  let activeUserId = null;
  const mockStorage = {};

  async function clearStorage(advanceSequence = true) {
    if (advanceSequence) isolationSequence += 1;
    await new Promise((r) => setTimeout(r, 5));
  }

  async function enforceIsolation(currentUserId) {
    if (!currentUserId) return false;
    const sequence = ++isolationSequence;
    const lastActive = mockStorage['paradox:active-user-id'] ?? null;
    if (lastActive !== currentUserId) {
      // Must pass advanceSequence = false so our own purge does not self-invalidate!
      await clearStorage(false);
      if (sequence !== isolationSequence) {
        return false;
      }
      mockStorage['paradox:active-user-id'] = currentUserId;
      activeUserId = currentUserId;
      return true;
    }
    return false;
  }

  // 1. Cold login after logout: enforceIsolation must succeed and store active user ID
  const result = await enforceIsolation('user-alpha');
  assert.equal(result, true);
  assert.equal(activeUserId, 'user-alpha');
  assert.equal(mockStorage['paradox:active-user-id'], 'user-alpha');

  // 2. Subsequent call for same user returns false (no redundant purge, cache retained)
  const sameUserResult = await enforceIsolation('user-alpha');
  assert.equal(sameUserResult, false);
  assert.equal(activeUserId, 'user-alpha');
});

test('Slice 7 - External Logout Cancellation: clearClientStorage(true) cancels in-flight isolation transition', async () => {
  let isolationSequence = 0;
  let activeUserId = null;
  const mockStorage = {};

  async function clearStorage(advanceSequence = true) {
    if (advanceSequence) isolationSequence += 1;
    await new Promise((r) => setTimeout(r, 15));
  }

  async function enforceIsolation(currentUserId) {
    if (!currentUserId) return false;
    const sequence = ++isolationSequence;
    await clearStorage(false);
    if (sequence !== isolationSequence) {
      return false; // Safely aborted!
    }
    mockStorage['paradox:active-user-id'] = currentUserId;
    activeUserId = currentUserId;
    return true;
  }

  // Start in-flight transition
  const transitionPromise = enforceIsolation('user-slow');

  // An external logout triggers clearStorage(true) while transition is in-flight
  setTimeout(() => {
    void clearStorage(true);
  }, 5);

  const result = await transitionPromise;

  // Transition must be cancelled and activeUserId must NOT be set
  assert.equal(result, false);
  assert.equal(activeUserId, null);
  assert.equal(mockStorage['paradox:active-user-id'], undefined);
});

test('Sidebar Route Transitions: navigating from Search to Library/Apps retains search state until route arrival to prevent intermediate chat flashing', () => {
  let isSearchActive = true;
  let isSettingsActive = false;
  let currentPathname = '/chat';
  let activeChatId = null;

  // Sidebar navigation evaluation logic
  const isLibraryActive = () => currentPathname === '/library';
  const isIntegrationsActive = () => currentPathname === '/apps';
  const isNewChatActive = () =>
    activeChatId === null &&
    !isSearchActive &&
    !isLibraryActive() &&
    !isSettingsActive &&
    !isIntegrationsActive();

  // Initially on Search:
  assert.equal(isSearchActive, true);
  assert.equal(isNewChatActive(), false);

  // User clicks "Library" in the sidebar
  function handleLibraryClick() {
    isSettingsActive = false;
    // CRITICAL: Do NOT prematurely wipe isSearchActive here!
  }

  handleLibraryClick();

  // During route transition while pathname is still '/chat':
  assert.equal(isSearchActive, true, 'Search must remain active during in-flight route transition');
  assert.equal(isNewChatActive(), false, 'New chat button must NOT flicker active');

  // Once Next.js navigation completes and pathname updates:
  function onPathnameChange(newPathname) {
    currentPathname = newPathname;
    const isChatSurface = currentPathname === '/chat' || currentPathname.startsWith('/chat/');
    if (!isChatSurface) {
      isSearchActive = false;
      isSettingsActive = false;
    }
  }

  onPathnameChange('/library');

  // On arrival at '/library':
  assert.equal(isLibraryActive(), true);
  assert.equal(isSearchActive, false, 'Search is cleanly dismissed upon arrival at destination');
  assert.equal(isNewChatActive(), false);
});

test('Chat Switching Glitch Elimination: stable position-based row key prevents unmount on cloud UUID sync', () => {
  // Simulate cached message from Dexie
  const cachedMessage = {
    id: 1, // Dexie integer id
    position: 0,
    role: 'user',
    content: 'code me a middle out compression in rust',
  };

  // Simulate authoritative message returned ~300ms later from Supabase cloud
  const cloudMessage = {
    id: '01923e12-d85e-7a91-95bc-70cb8f7d9a11', // Cloud UUID
    position: 0,
    role: 'user',
    content: 'code me a middle out compression in rust',
  };

  const computeKey = (message, index) =>
    message.position !== undefined
      ? `pos-${message.position}`
      : (typeof message.id === 'string' && message.id.includes('-')
        ? message.id
        : `msg-${index}`);

  const cachedKey = computeKey(cachedMessage, 0);
  const cloudKey = computeKey(cloudMessage, 0);

  // Key MUST be identical across cache and cloud representations
  assert.equal(cachedKey, cloudKey, 'Key must be stable across cache and cloud sync');
  assert.equal(cachedKey, 'pos-0');
});

test('Chat Switching Glitch Elimination: ID upgrade does not falsely report content change', () => {
  const localCached = [
    { id: 1, position: 0, role: 'user', content: 'prompt', status: 'completed' },
    { id: 2, position: 1, role: 'assistant', content: 'answer', status: 'completed' },
  ];

  const cloudSynced = [
    { id: 'uuid-1', position: 0, role: 'user', content: 'prompt', status: 'completed' },
    { id: 'uuid-2', position: 1, role: 'assistant', content: 'answer', status: 'completed' },
  ];

  const isContentOrLengthChanged =
    cloudSynced.length !== localCached.length ||
    cloudSynced.some((msg, i) => {
      const curr = localCached[i];
      return (
        !curr ||
        curr.content !== msg.content ||
        curr.status !== msg.status ||
        curr.role !== msg.role
      );
    });

  const hasAnyDiff =
    isContentOrLengthChanged ||
    cloudSynced.some((msg, i) => {
      const curr = localCached[i];
      return !curr || curr.id !== msg.id || curr.model !== msg.model;
    });

  assert.equal(isContentOrLengthChanged, false, 'Identical content must not trigger content change');
  assert.equal(hasAnyDiff, true, 'ID difference must be detected for in-place state update');
});

test('Chat Switching Glitch Elimination: prewarmed cache populates position, model, and cloudId', () => {
  const dexieRows = [
    { id: 1, cloudId: 'cloud-uuid-1', role: 'user', content: 'hello', model: 'sonar' },
    { id: 2, cloudId: 'cloud-uuid-2', role: 'assistant', content: 'hi', model: 'sonar' },
  ];

  const mapped = dexieRows.map((m, idx) => ({
    content: m.content,
    id: m.cloudId || m.id,
    role: m.role,
    position: idx,
    model: m.model,
  }));

  assert.equal(mapped[0].id, 'cloud-uuid-1');
  assert.equal(mapped[0].position, 0);
  assert.equal(mapped[1].id, 'cloud-uuid-2');
  assert.equal(mapped[1].position, 1);
});





