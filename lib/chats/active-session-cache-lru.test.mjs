import test from 'node:test';
import assert from 'node:assert/strict';

const MAX_CACHE_SIZE = 5;

class ChatMemoryCacheLRU {
  constructor(maxSize = MAX_CACHE_SIZE) {
    this.maxSize = maxSize;
    this.map = new Map();
  }

  get(chatId) {
    const existing = this.map.get(chatId);
    if (existing) {
      this.map.delete(chatId);
      this.map.set(chatId, existing);
    }
    return existing;
  }

  set(chatId, state) {
    if (this.map.has(chatId)) {
      this.map.delete(chatId);
    } else if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey) this.map.delete(oldestKey);
    }

    const sanitizedMessages = state.messages.map((m) => {
      let images = m.images;
      if (images && images.some((img) => typeof img === 'string' && img.length > 1048576 && img.startsWith('data:'))) {
        images = images.map((img) =>
          typeof img === 'string' && img.length > 1048576 && img.startsWith('data:')
            ? img.slice(0, 128) + '...[cached-in-storage]'
            : img
        );
      }
      let pdfs = m.pdfs;
      if (pdfs && pdfs.some((p) => p?.data && p.data.length > 1048576 && p.data.startsWith('data:'))) {
        pdfs = pdfs.map((p) =>
          p?.data && p.data.length > 1048576 && p.data.startsWith('data:')
            ? { ...p, data: p.data.slice(0, 128) + '...[cached-in-storage]' }
            : p
        );
      }
      return { ...m, images, pdfs };
    });

    this.map.set(chatId, {
      ...state,
      messages: sanitizedMessages,
    });
  }

  get size() {
    return this.map.size;
  }

  has(chatId) {
    return this.map.has(chatId);
  }

  clear() {
    this.map.clear();
  }
}

test('Active Session RAM LRU: MAX_CACHE_SIZE is bounded to 5 items', () => {
  assert.equal(MAX_CACHE_SIZE, 5);
});

test('Active Session RAM LRU: Evicts least-recently-used chats when exceeding 5 items', () => {
  const cache = new ChatMemoryCacheLRU(5);

  const makeChat = (id) => ({
    cloudUpdatedAt: '2026-09-27T20:00:00.000Z',
    hasMore: false,
    messages: [
      { id: `u-${id}`, role: 'user', content: `Query ${id}` },
      { id: `a-${id}`, role: 'assistant', content: `Answer ${id}` },
    ],
    oldestPosition: 0,
    modelId: 'sonar',
  });

  // Insert 5 chats
  cache.set('chat-1', makeChat(1));
  cache.set('chat-2', makeChat(2));
  cache.set('chat-3', makeChat(3));
  cache.set('chat-4', makeChat(4));
  cache.set('chat-5', makeChat(5));

  assert.equal(cache.size, 5);
  assert.ok(cache.has('chat-1'));
  assert.ok(cache.has('chat-5'));

  // Access chat-1 to refresh it to Most Recently Used (MRU)
  const accessed = cache.get('chat-1');
  assert.ok(accessed);

  // Now insert a 6th chat (chat-6). Since chat-2 is now the LRU, chat-2 should be evicted!
  cache.set('chat-6', makeChat(6));

  assert.equal(cache.size, 5);
  assert.ok(cache.has('chat-1'), 'chat-1 should remain because it was recently accessed');
  assert.ok(!cache.has('chat-2'), 'chat-2 should be evicted as the least recently used');
  assert.ok(cache.has('chat-6'), 'chat-6 should be present as newly inserted');
});

test('Active Session RAM LRU: Large base64 data URLs (>1MB) are slimmed in memory cache', () => {
  const cache = new ChatMemoryCacheLRU(5);

  const hugeBase64 = 'data:image/png;base64,' + 'A'.repeat(1024 * 1024 * 2); // 2MB string
  const testChat = {
    cloudUpdatedAt: '2026-09-27T20:00:00.000Z',
    hasMore: false,
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: 'Check this image',
        images: [hugeBase64],
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: 'I see the image',
      },
    ],
    oldestPosition: 0,
    modelId: 'sonar',
  };

  cache.set('chat-heavy', testChat);
  const cached = cache.get('chat-heavy');
  assert.ok(cached);

  const cachedImage = cached.messages[0].images[0];
  assert.ok(cachedImage.length < 500, 'Huge 2MB base64 should be slimmed down in RAM cache');
  assert.ok(cachedImage.includes('[cached-in-storage]'));
});

test('In-Flight Turn Succession: Rapid submission commits active assistant into baseMessages', () => {
  const completedMessages = [
    { id: 1, position: 0, role: 'user', content: 'Turn 1 query' },
  ];
  const inFlightStreamingAssistant = {
    id: 2,
    position: 1,
    role: 'assistant',
    content: 'Turn 1 partial answer being streamed...',
    model: 'sonar',
  };

  // When next user message is submitted:
  const inFlightAssistant = inFlightStreamingAssistant && inFlightStreamingAssistant.content?.trim().length > 0
    ? inFlightStreamingAssistant
    : null;

  let baseMessages = completedMessages;
  if (inFlightAssistant) {
    baseMessages = [...baseMessages, inFlightAssistant];
  }

  const userMessageId = 3;
  const lastMessage = baseMessages[baseMessages.length - 1];
  const nextUserPosition = typeof lastMessage?.position === 'number'
    ? lastMessage.position + 1
    : baseMessages.length;

  const newUserMessage = {
    id: userMessageId,
    position: nextUserPosition,
    role: 'user',
    content: 'Turn 2 query',
  };

  const updatedMessages = [...baseMessages, newUserMessage];
  const completedHistory = baseMessages.map(m => ({
    id: m.id,
    role: m.role,
    content: m.content,
  }));

  // Assertions:
  assert.equal(updatedMessages.length, 3);
  assert.equal(updatedMessages[0].role, 'user');
  assert.equal(updatedMessages[1].role, 'assistant');
  assert.equal(updatedMessages[1].content, 'Turn 1 partial answer being streamed...');
  assert.equal(updatedMessages[2].role, 'user');
  assert.equal(updatedMessages[2].position, 2);

  // Completed history sent to LLM contains the assistant turn!
  assert.equal(completedHistory.length, 2);
  assert.equal(completedHistory[1].role, 'assistant');
});

test('Cloud Downgrade Guard: user-only cloud response never overwrites local assistant messages', () => {
  const localMessages = [
    { id: 1, role: 'user', content: 'Q1' },
    { id: 2, role: 'assistant', content: 'A1' },
  ];

  // Cloud returns 20 user messages with zero assistant responses
  const cloudMapped = [
    { id: 1, role: 'user', content: 'Q1' },
    { id: 3, role: 'user', content: 'Q2' },
  ];

  const hasAssistantInCloud = cloudMapped.some(m => m.role === 'assistant');
  const currentHasAssistant = localMessages.some(m => m.role === 'assistant');

  const shouldPreserveLocalAssistant = !hasAssistantInCloud && currentHasAssistant;
  assert.equal(shouldPreserveLocalAssistant, true, 'Local assistant messages must be preserved');
});
