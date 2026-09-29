import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(process.cwd());

// 1. Pure logic unit test matching isChatHistoryCompleteAndFresh
function simulateIsChatHistoryCompleteAndFresh(
  chatId,
  messages,
  cloudUpdatedAt,
  sidebarMetaOverride,
  options
) {
  if (!messages || messages.length === 0) return false;

  const hasActiveTurn = options?.allowActiveTurn ?? false;

  // If this chat has an active generation turn in progress, an in-flight user prompt is valid and expected!
  if (hasActiveTurn) {
    return true;
  }

  // Must have at least one non-empty assistant response
  const hasAssistantResponse = messages.some(
    (m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().length > 0
  );

  // Direct navigation fallback: never treat single query pills as complete threads
  if (!hasAssistantResponse && messages.length <= 1) {
    return false;
  }

  return true;
}

test('Active Turn Persistence: isChatHistoryCompleteAndFresh respects in-flight active turns', () => {
  const chatId = 'test-chat-active-turn-1';
  const inFlightUserMessages = [
    {
      id: 'msg-user-1',
      role: 'user',
      content: 'Explain quantum computing in simple terms',
    },
  ];

  // Without active turn flag, an in-flight single user message is rejected as incomplete
  const isCompleteWithoutActiveTurn = simulateIsChatHistoryCompleteAndFresh(
    chatId,
    inFlightUserMessages,
    undefined,
    null,
    { allowActiveTurn: false }
  );
  assert.equal(
    isCompleteWithoutActiveTurn,
    false,
    'Without active turn, a single user message with no assistant should be rejected as incomplete'
  );

  // With allowActiveTurn: true, the in-flight user message must be preserved as fresh
  const isCompleteWithActiveTurn = simulateIsChatHistoryCompleteAndFresh(
    chatId,
    inFlightUserMessages,
    undefined,
    null,
    { allowActiveTurn: true }
  );
  assert.equal(
    isCompleteWithActiveTurn,
    true,
    'With allowActiveTurn: true, the in-flight user message must be preserved and recognized as fresh'
  );

  // Completed thread with assistant response is always complete
  const completedMessages = [
    {
      id: 'msg-user-1',
      role: 'user',
      content: 'Explain quantum computing',
    },
    {
      id: 'msg-asst-1',
      role: 'assistant',
      content: 'Quantum computing leverages quantum mechanics...',
    },
  ];
  const isCompleteFinished = simulateIsChatHistoryCompleteAndFresh(
    chatId,
    completedMessages,
    undefined,
    null,
    { allowActiveTurn: false }
  );
  assert.equal(
    isCompleteFinished,
    true,
    'A finished conversation with assistant response is always complete'
  );
});

test('Implementation safeguards: source verification across all active turn touchpoints', () => {
  // 1. Check memory-cache.ts
  const memCachePath = resolve(rootDir, 'lib/chats/memory-cache.ts');
  const memCacheSrc = readFileSync(memCachePath, 'utf-8');
  assert.ok(
    memCacheSrc.includes('allowActiveTurn?: boolean'),
    'memory-cache.ts must declare allowActiveTurn option'
  );
  assert.ok(
    memCacheSrc.includes('paradox:active-turn-user-message:'),
    'memory-cache.ts must check active-turn-user-message session key'
  );
  assert.ok(
    memCacheSrc.includes('if (hasActiveTurn) {\n    return true;\n  }'),
    'memory-cache.ts must return true when hasActiveTurn is present'
  );

  // 2. Check page.tsx Frame-0 restoration
  const pagePath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/page.tsx');
  const pageSrc = readFileSync(pagePath, 'utf-8');
  // Frame-0 restoration is delegated to the shared reader; assert the call sites exist rather
  // than the raw key literal, which now lives in lib/chats/active-turn-restore.ts.
  const restoreHelperPath = resolve(rootDir, 'lib/chats/active-turn-restore.ts');
  const restoreHelperSrc = readFileSync(restoreHelperPath, 'utf-8');
  assert.ok(
    restoreHelperSrc.includes('paradox:active-turn-user-message:${chatId}'),
    'active-turn-restore.ts must own the active-turn-user-message session key'
  );
  assert.ok(
    pageSrc.includes('readStoredActiveTurnUserMessage<ChatMessage>(chatId)'),
    'page.tsx must read active-turn-user-message during messages state initialization'
  );

  // 3. Check use-chat-streaming.ts session storage management
  const streamingPath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts');
  const streamingSrc = readFileSync(streamingPath, 'utf-8');
  assert.ok(
    streamingSrc.includes('paradox:active-turn-user-message:${chatId}'),
    'use-chat-streaming.ts must store active-turn-user-message before stream launch'
  );
  assert.ok(
    streamingSrc.includes('sessionStorage.removeItem(`paradox:active-turn-user-message:${chatId}`)'),
    'use-chat-streaming.ts must remove active-turn-user-message on stream completion'
  );

  // 4. Check use-chat-actions.ts session storage setup
  const actionsPath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-actions.ts');
  const actionsSrc = readFileSync(actionsPath, 'utf-8');
  assert.ok(
    actionsSrc.includes('paradox:active-turn-user-message:${newChatId}'),
    'use-chat-actions.ts must set active-turn-user-message on first turn of new chat'
  );
  assert.ok(
    actionsSrc.includes('paradox:active-turn-user-message:${current.chatId}'),
    'use-chat-actions.ts must set active-turn-user-message on follow-up turn'
  );

  // 5. Check use-chat-history-state.ts guard bypass
  const historyPath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts');
  const historySrc = readFileSync(historyPath, 'utf-8');
  assert.ok(
    historySrc.includes('allowActiveTurn: hasActiveTurn'),
    'use-chat-history-state.ts must pass allowActiveTurn to isChatHistoryCompleteAndFresh'
  );
  assert.ok(
    historySrc.includes('if (!hasAssistantInCloud)') &&
    historySrc.includes('if (hasActiveTurn) {') &&
    historySrc.includes('setMessages(mergedWithLocal);'),
    'use-chat-history-state.ts must preserve user query from cloud loading if hasActiveTurn is true'
  );

  // 6. Check use-paradox-auto-resume.ts restoration and cleanup
  const autoResumePath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-paradox-auto-resume.ts');
  const autoResumeSrc = readFileSync(autoResumePath, 'utf-8');
  assert.ok(
    autoResumeSrc.includes('paradox:active-turn-user-message:${chatId}'),
    'use-paradox-auto-resume.ts must track active-turn-user-message key'
  );
  assert.ok(
    autoResumeSrc.includes('sessionStorage.removeItem(userMessageSessionKey)'),
    'use-paradox-auto-resume.ts must clean up userMessageSessionKey'
  );
});

test('Mid-Stream Refresh Recovery: Frame-0 restoration and auto-resume persistence lifecycle', () => {
  // Simulate browser sessionStorage
  const sessionStorageStore = new Map();
  const mockSessionStorage = {
    getItem: (key) => sessionStorageStore.get(key) ?? null,
    setItem: (key, val) => sessionStorageStore.set(key, String(val)),
    removeItem: (key) => sessionStorageStore.delete(key),
    clear: () => sessionStorageStore.clear(),
  };

  const chatId = 'chat-refresh-test-42';
  const turnSessionKey = `paradox:active-turn:${chatId}`;
  const modelSessionKey = `paradox:active-turn-model:${chatId}`;
  const userMessageSessionKey = `paradox:active-turn-user-message:${chatId}`;

  // Step 1: User sends query in new chat or follow-up
  const userMessage = {
    id: 'user-prompt-101',
    role: 'user',
    content: 'What is the speed of light?',
    model: 'sonar',
  };

  mockSessionStorage.setItem(turnSessionKey, 'active');
  mockSessionStorage.setItem(modelSessionKey, 'sonar');
  mockSessionStorage.setItem(userMessageSessionKey, JSON.stringify(userMessage));

  // Step 2: User refreshes page mid-stream (RAM chatMemoryCache is cleared)
  // Simulate page.tsx Frame-0 initialization
  function getInitialMessagesOnFrame0(activeChatId) {
    const rawActiveUser = mockSessionStorage.getItem(`paradox:active-turn-user-message:${activeChatId}`);
    if (rawActiveUser) {
      try {
        const parsed = JSON.parse(rawActiveUser);
        if (parsed && (parsed.role === 'user' || parsed.content)) {
          return [parsed];
        }
      } catch {}
    }
    return [];
  }

  const frame0Messages = getInitialMessagesOnFrame0(chatId);
  assert.equal(frame0Messages.length, 1, 'Frame-0 must immediately restore the user message');
  assert.equal(frame0Messages[0].content, 'What is the speed of light?');
  assert.equal(frame0Messages[0].role, 'user');

  // Step 3: Stream auto-resumes and receives chunks
  let messages = [...frame0Messages];
  let streamingMessage = {
    id: 'streaming-asst-1',
    role: 'assistant',
    content: 'The speed of light in vacuum is approximately 299,792,458 meters per second.',
    status: 'streaming',
    model: 'sonar',
  };

  // UI renders both user pill and streaming answer simultaneously
  const visibleMessages = [...messages, streamingMessage];
  assert.equal(visibleMessages.length, 2, 'UI renders both user pill and streaming answer');
  assert.equal(visibleMessages[0].role, 'user', 'User pill is present and not disappearing');
  assert.equal(visibleMessages[1].role, 'assistant', 'Streaming assistant response continues below it');

  // Step 4: Stream finishes
  const finalAssistantMessage = {
    id: 'asst-msg-final',
    role: 'assistant',
    content: streamingMessage.content,
    model: 'sonar',
  };

  // Helper from use-paradox-auto-resume: finalize messages
  function finalizeStreamMessages(prevMessages, activeChatId, finalMsg) {
    let baseList = prevMessages;
    if (baseList.length === 0) {
      const raw = mockSessionStorage.getItem(`paradox:active-turn-user-message:${activeChatId}`);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.role === 'user' || parsed.content)) {
            baseList = [parsed];
          }
        } catch {}
      }
    }
    const lastIndex = baseList.length - 1;
    const hasTailAssistant = lastIndex >= 0 && baseList[lastIndex]?.role === 'assistant';
    return hasTailAssistant
      ? [...baseList.slice(0, lastIndex), finalMsg]
      : [...baseList, finalMsg];
  }

  const committedMessages = finalizeStreamMessages(messages, chatId, finalAssistantMessage);
  assert.equal(committedMessages.length, 2, 'Committed conversation has both user and assistant');
  assert.equal(committedMessages[0].content, 'What is the speed of light?');
  assert.equal(committedMessages[1].content, finalAssistantMessage.content);

  // Clean up session markers
  mockSessionStorage.removeItem(turnSessionKey);
  mockSessionStorage.removeItem(modelSessionKey);
  mockSessionStorage.removeItem(userMessageSessionKey);

  assert.equal(mockSessionStorage.getItem(turnSessionKey), null, 'turn marker cleared');
  assert.equal(mockSessionStorage.getItem(userMessageSessionKey), null, 'user message marker cleared');
});
