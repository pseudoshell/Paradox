import test from 'node:test';
import assert from 'node:assert/strict';

test('First-turn feedKey stability: new chat preserves feedKey during chatId sync to prevent UI blink', () => {
  // Simulate the page.tsx render-time state transition machine
  class ChatStateTransitionMachine {
    constructor(initialChatId = null) {
      this.chatId = initialChatId;
      this.prevChatId = initialChatId;
      this.isNewChatCreated = false;
      this.isInitialView = !initialChatId;
      this.feedKey = initialChatId ?? 'initial-chat';
    }

    // Corresponds to handleSubmit in use-chat-actions.ts (Frame 1)
    submitFirstPrompt() {
      this.isInitialView = false;
    }

    // Corresponds to onChatCreated in use-chat-actions.ts after createChatSession resolves
    onServerChatCreated(newChatId) {
      this.isNewChatCreated = true;
      this.chatId = newChatId;
      this.syncOnRender();
    }

    // Corresponds to selectChat in page.tsx (user clicks an existing chat in sidebar)
    selectExistingChat(targetChatId) {
      this.isNewChatCreated = false;
      this.chatId = targetChatId;
      this.syncOnRender();
    }

    // Corresponds to handleNewChat in page.tsx (user resets to new chat)
    resetToNewChat() {
      this.isNewChatCreated = false;
      this.chatId = null;
      this.isInitialView = true;
      this.feedKey = `new-chat-${Date.now()}`;
      this.syncOnRender();
    }

    // Corresponds to: if (chatId !== prevChatId) in page.tsx
    syncOnRender() {
      if (this.chatId !== this.prevChatId) {
        this.prevChatId = this.chatId;
        if (this.isNewChatCreated) {
          // Retain optimistic message and active stream during new chat URL sync.
          // Keep feedKey stable so motion.div container does NOT unmount or blink!
          this.isInitialView = false;
        } else {
          this.feedKey = this.chatId ?? `new-chat-${Date.now()}`;
        }
      }
    }
  }

  // 1. Initial empty state on /chat
  const machine = new ChatStateTransitionMachine(null);
  assert.equal(machine.feedKey, 'initial-chat');
  assert.equal(machine.isInitialView, true);

  // 2. User submits the first prompt (Frame 1)
  machine.submitFirstPrompt();
  const mountedKeyOnSubmit = machine.feedKey;
  assert.equal(mountedKeyOnSubmit, 'initial-chat');
  assert.equal(machine.isInitialView, false);

  // 3. ~500ms later, server returns newly created chatId
  machine.onServerChatCreated('01923456-789a-7bc8-9def-0123456789ab');
  assert.equal(
    machine.feedKey,
    mountedKeyOnSubmit,
    'feedKey MUST remain identical when new chat receives its cloud chatId to prevent unmounting and blinking',
  );
  assert.equal(machine.chatId, '01923456-789a-7bc8-9def-0123456789ab');

  // 4. User navigates to a different chat from the sidebar
  machine.selectExistingChat('01999999-0000-7000-8000-000000000001');
  assert.equal(
    machine.feedKey,
    '01999999-0000-7000-8000-000000000001',
    'feedKey MUST change when navigating to an existing chat so the cascading entrance animation plays',
  );

  // 5. User clicks "New Chat" to return to /chat
  const prevKey = machine.feedKey;
  machine.resetToNewChat();
  assert.notEqual(
    machine.feedKey,
    prevKey,
    'feedKey MUST refresh when starting a fresh new chat session',
  );
  assert.equal(machine.isInitialView, true);
});

test('ChatHeader empty page calculation: prevents delayed left pill pop by updating immediately on prompt send', () => {
  const computeEmptyState = ({ isInitialView, activeChatId, currentPath }) => {
    const isNewChatPath = currentPath === '/' || currentPath === '/chat';
    const isEmptyNewChatPage = (isInitialView ?? !activeChatId) && !activeChatId && isNewChatPath;
    const shouldShowNewChatButton = !isEmptyNewChatPage;
    return { isEmptyNewChatPage, shouldShowNewChatButton };
  };

  // State A: User is on /chat before sending any query
  const beforeSend = computeEmptyState({
    isInitialView: true,
    activeChatId: null,
    currentPath: '/chat',
  });
  assert.equal(beforeSend.isEmptyNewChatPage, true);
  assert.equal(beforeSend.shouldShowNewChatButton, false, 'New chat button should be hidden on empty initial view');

  // State B: Frame 1 immediately upon clicking submit (isInitialView flips to false, cloud session in flight)
  const onSendFrame1 = computeEmptyState({
    isInitialView: false,
    activeChatId: null, // Still in flight!
    currentPath: '/chat',
  });
  assert.equal(onSendFrame1.isEmptyNewChatPage, false);
  assert.equal(
    onSendFrame1.shouldShowNewChatButton,
    true,
    'New chat button MUST show immediately on submit frame, synchronizing with composer departure',
  );

  // State C: ~500ms later when activeChatId arrives from server
  const onCloudCreated = computeEmptyState({
    isInitialView: false,
    activeChatId: '01923456-789a-7bc8-9def-0123456789ab',
    currentPath: '/chat/01923456-789a-7bc8-9def-0123456789ab',
  });
  assert.equal(onCloudCreated.isEmptyNewChatPage, false);
  assert.equal(
    onCloudCreated.shouldShowNewChatButton,
    true,
    'Button visibility MUST remain true when cloud ID arrives, preventing delayed spring jump or blink',
  );
});
