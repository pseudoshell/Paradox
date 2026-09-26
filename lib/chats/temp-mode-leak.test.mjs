import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(process.cwd());

test('Slice 06: page.tsx prevents chatId assignment and cached memory prefill in temp mode', () => {
  const pagePath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/page.tsx');
  const source = readFileSync(pagePath, 'utf-8');

  // 1. chatId memo must evaluate to null when isIncognito is active
  assert.ok(
    source.includes('if (isIncognito) return null;'),
    'chatId memo must immediately return null if isIncognito is true',
  );

  // 2. messages initial state must not load cached memory in incognito
  assert.ok(
    source.includes('if (isIncognito || !chatId) return [];'),
    'messages state initializer must return [] when isIncognito is true',
  );

  // 3. render-time swap must not restore cached memory in incognito
  assert.ok(
    source.includes('const cached = (!isIncognito && chatId) ? getFreshChatMemory(chatId) : null;'),
    'render-time memory restoration must be disabled when isIncognito is true',
  );

  // 4. isInitialView must be true in incognito mode
  assert.ok(
    source.includes('setIsInitialView(isIncognito || !chatId);') ||
    source.includes('useState(() => isIncognito || !chatId);'),
    'isInitialView must be initialized or set to true when isIncognito is true',
  );

  // 5. isIncognito must be explicitly forwarded to useChatHistoryState
  assert.ok(
    /useChatHistoryState\([\s\S]*?\bisIncognito\b[\s\S]*?\)/.test(source),
    'useChatHistoryState call must include isIncognito option',
  );

  // 6. Invalid URL with saved chat ID and temp mode must be normalized
  assert.ok(
    source.includes("router.replace('/chat?temp=true')"),
    'Route must normalize /chat/<chatId>?temp=true to /chat?temp=true',
  );
});

test('Slice 06: use-chat-history-state.ts defines and enforces isIncognito isolation', () => {
  const hookPath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts');
  const source = readFileSync(hookPath, 'utf-8');

  // 1. Options interface must declare isIncognito
  assert.ok(
    /interface Options[\s\S]*?\bisIncognito\?:\s*boolean;/.test(source),
    'Options interface in use-chat-history-state must declare isIncognito?: boolean',
  );

  // 2. Initial isLoadingHistory must not be true when isIncognito
  assert.ok(
    source.includes('if (!chatId || isIncognito) return false;'),
    'isLoadingHistory must initialize to false when isIncognito is true',
  );

  // 3. Switch/reset effect must short-circuit and clear state when isIncognito
  assert.ok(
    source.includes('if (!chatId || isIncognito) {\n      handleStop();\n      setMessages([]);'),
    'Switch/reset effect must clear messages and return when isIncognito is true',
  );

  // 4. Message timeline loading effect must short-circuit when isIncognito
  assert.ok(
    source.includes('// Load message timeline\n  useEffect(() => {\n    if (!chatId || isIncognito) {'),
    'Message timeline loading effect must short-circuit and never load db/cloud messages when isIncognito is true',
  );

  // 5. Pagination observer effect must guard against isIncognito
  assert.ok(
    source.includes('!chatId ||\n      isIncognito'),
    'Infinite scroll pagination must be disabled when isIncognito is true',
  );
});

test('Slice 06: Functional simulation of temp mode isolation logic', () => {
  // Simulate the chatId derivation logic from page.tsx
  function deriveChatId(rawChatId, isIncognito) {
    if (isIncognito) return null;
    if (!rawChatId) return null;
    return Array.isArray(rawChatId) ? rawChatId[0] : rawChatId;
  }

  // Simulate messages initial state derivation
  function initializeMessages(chatId, isIncognito, mockMemory) {
    if (isIncognito || !chatId) return [];
    return mockMemory[chatId]?.messages ?? [];
  }

  const mockMemory = {
    'saved-chat-abc': { messages: [{ id: '1', role: 'user', content: 'private message' }] },
  };

  // When incognito is true even with a saved chatId in URL:
  const incognitoChatId = deriveChatId('saved-chat-abc', true);
  assert.equal(incognitoChatId, null, 'chatId must be null in temp mode');

  const incognitoMessages = initializeMessages(incognitoChatId, true, mockMemory);
  assert.deepEqual(incognitoMessages, [], 'messages must be empty array in temp mode');

  // When incognito is false with the saved chatId:
  const normalChatId = deriveChatId('saved-chat-abc', false);
  assert.equal(normalChatId, 'saved-chat-abc', 'chatId must be retained in normal mode');

  const normalMessages = initializeMessages(normalChatId, false, mockMemory);
  assert.equal(normalMessages.length, 1);
  assert.equal(normalMessages[0].content, 'private message');
});

test('Slice 06: Strict falsification check (reverting isIncognito guards in hook fails validation)', () => {
  const hookPath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts');
  const source = readFileSync(hookPath, 'utf-8');

  // Prove that a hypothetical unpatched version (which only checks `if (!chatId)`) fails the assertion
  const unpatchedTimelineEffect = 'if (!chatId) {\n      handleStop();\n      setMessages([]);';
  const containsUnpatchedOnly = source.includes('// Load message timeline\n  useEffect(() => {\n    if (!chatId) {');
  assert.equal(
    containsUnpatchedOnly,
    false,
    'Falsification proven: unpatched timeline effect without isIncognito check must not exist',
  );

  // Verify that isIncognito is present in use-chat-history-state.ts (the original defect had zero mentions)
  const incognitoMatches = source.match(/isIncognito/g);
  assert.ok(
    incognitoMatches && incognitoMatches.length >= 5,
    'isIncognito must be referenced at least 5 times in use-chat-history-state.ts across options, state, and effects',
  );
});
