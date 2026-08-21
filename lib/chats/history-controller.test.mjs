import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendCloudChatHistory,
  mergeCloudMessagePage,
  removeCloudChat,
  replaceCloudChatHistory,
  upsertCloudChat,
} from './client-state.ts';
import { CloudHistoryController } from './history-controller.ts';

const CHAT_ID = '01900000-0000-7000-8000-0000000060c1';
const OTHER_CHAT_ID = '01900000-0000-7000-8000-0000000060c2';
const stateAdapter = {
  appendChats: appendCloudChatHistory,
  mergeMessages: mergeCloudMessagePage,
  removeChat: removeCloudChat,
  replaceChats: replaceCloudChatHistory,
  upsertChat: upsertCloudChat,
};

function chat(id, title = `Chat ${id.slice(-1)}`) {
  return {
    archivedAt: null,
    branchAtPosition: null,
    createdAt: '2026-08-03T10:00:00.000Z',
    id,
    mode: 'chat',
    modelId: 'test-model',
    parentChatId: null,
    title,
    updatedAt: '2026-08-03T10:01:00.000Z',
  };
}

function message(position, chatId = CHAT_ID, overrides = {}) {
  return {
    attachmentDescriptors: [],
    chatId,
    completedAt: '2026-08-03T10:00:02.000Z',
    content: `Message ${position}`,
    createdAt: '2026-08-03T10:00:01.000Z',
    errorCode: null,
    errorMessage: null,
    id: `01900000-0000-7000-8000-${String(position + 1).padStart(12, '0')}`,
    position,
    role: position % 2 === 0 ? 'user' : 'assistant',
    sourceDescriptors: [],
    status: 'completed',
    updatedAt: '2026-08-03T10:00:02.000Z',
    ...overrides,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

test('loads bounded chat pages and reconciles cloud mutations', async () => {
  const calls = [];
  const pages = [
    { chats: [chat(CHAT_ID)], nextCursor: 'next-page' },
    { chats: [chat(OTHER_CHAT_ID)], nextCursor: null },
  ];
  const controller = new CloudHistoryController({
    async listChats(options) {
      calls.push(options);
      return pages.shift();
    },
    async listMessages() {
      throw new Error('Unexpected message request');
    },
  }, stateAdapter, { chatPageSize: 10 });

  await controller.loadInitialChats();
  await controller.loadMoreChats();
  controller.reconcileChat(chat(OTHER_CHAT_ID, 'Renamed'));
  controller.removeChat(CHAT_ID);

  assert.equal(calls[0].limit, 10);
  assert.equal(calls[0].cursor, undefined);
  assert.equal(calls[1].cursor, 'next-page');
  assert.deepEqual(
    controller.snapshot.chatHistory.chats.map(({ id }) => id),
    [OTHER_CHAT_ID],
  );
  assert.equal(controller.snapshot.chatHistory.chats[0].title, 'Renamed');
});

test('invalidates an in-flight chat page before mutation reconciliation', async () => {
  const pending = deferred();
  let signal;
  const controller = new CloudHistoryController({
    async listChats(options) {
      if (!controller.snapshot.chatHistory) {
        return { chats: [chat(CHAT_ID)], nextCursor: 'next-page' };
      }
      signal = options.signal;
      return pending.promise;
    },
    async listMessages() {
      throw new Error('Unexpected message request');
    },
  }, stateAdapter);

  await controller.loadInitialChats();
  const stalePage = controller.loadMoreChats();
  controller.reconcileChat(chat(CHAT_ID, 'Renamed'));
  assert.equal(signal.aborted, true);
  pending.resolve({
    chats: [chat(CHAT_ID, 'Stale'), chat(OTHER_CHAT_ID)],
    nextCursor: null,
  });

  await assert.rejects(stalePage, { name: 'AbortError' });
  assert.equal(controller.snapshot.chatHistory.chats[0].title, 'Renamed');
  assert.equal(controller.snapshot.chatHistory.chats.length, 1);
});

test('opens the latest window and prepends bounded older messages', async () => {
  const calls = [];
  const pages = [
    {
      messages: [message(2), message(3), message(4)],
      nextPosition: null,
      previousPosition: 2,
    },
    {
      messages: [message(0), message(1), message(2)],
      nextPosition: null,
      previousPosition: null,
    },
  ];
  const controller = new CloudHistoryController({
    async listChats() {
      throw new Error('Unexpected chat request');
    },
    async listMessages(chatId, options) {
      calls.push({ chatId, options });
      return pages.shift();
    },
  }, stateAdapter);

  await controller.openChat(CHAT_ID);
  await controller.loadOlderMessages();

  assert.equal(calls[0].options.beforePosition, 'latest');
  assert.equal(calls[1].options.beforePosition, 2);
  assert.deepEqual(
    controller.snapshot.activeTimeline.messages.map(({ position }) => position),
    [0, 1, 2, 3, 4],
  );
});

test('prevents a stale route response from replacing the active timeline', async () => {
  const first = deferred();
  const second = deferred();
  const signals = [];
  const controller = new CloudHistoryController({
    async listChats() {
      throw new Error('Unexpected chat request');
    },
    listMessages(_chatId, options) {
      signals.push(options.signal);
      return signals.length === 1 ? first.promise : second.promise;
    },
  }, stateAdapter);

  const staleRequest = controller.openChat(CHAT_ID);
  const activeRequest = controller.openChat(OTHER_CHAT_ID);
  assert.equal(signals[0].aborted, true);

  second.resolve({
    messages: [message(0, OTHER_CHAT_ID)],
    nextPosition: null,
    previousPosition: null,
  });
  await activeRequest;
  first.resolve({
    messages: [message(0)],
    nextPosition: null,
    previousPosition: null,
  });

  await assert.rejects(staleRequest, { name: 'AbortError' });
  assert.equal(controller.snapshot.activeChatId, OTHER_CHAT_ID);
  assert.equal(
    controller.snapshot.activeTimeline.messages[0].chatId,
    OTHER_CHAT_ID,
  );
});

test('clearing a route aborts its request even if the transport resolves later', async () => {
  const pending = deferred();
  let signal;
  const controller = new CloudHistoryController({
    async listChats() {
      throw new Error('Unexpected chat request');
    },
    listMessages(_chatId, options) {
      signal = options.signal;
      return pending.promise;
    },
  }, stateAdapter);

  const request = controller.openChat(CHAT_ID);
  controller.clearActiveChat();
  assert.equal(signal.aborted, true);
  pending.resolve({
    messages: [message(0)],
    nextPosition: null,
    previousPosition: null,
  });

  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(controller.snapshot.activeChatId, null);
  assert.equal(controller.snapshot.activeTimeline, null);
});

test('dispose aborts in-flight work and permanently closes the controller', async () => {
  const pending = deferred();
  let signal;
  const controller = new CloudHistoryController({
    listChats(options) {
      signal = options.signal;
      return pending.promise;
    },
    async listMessages() {
      throw new Error('Unexpected message request');
    },
  }, stateAdapter);

  const request = controller.loadInitialChats();
  controller.dispose();
  assert.equal(signal.aborted, true);
  pending.resolve({ chats: [], nextCursor: null });

  await assert.rejects(request, { name: 'AbortError' });
  await assert.rejects(
    () => controller.loadInitialChats(),
    /has been disposed/,
  );
});

test('rejects page sizes outside the server pagination budget', () => {
  const api = {
    async listChats() {
      return { chats: [], nextCursor: null };
    },
    async listMessages() {
      return { messages: [], nextPosition: null, previousPosition: null };
    },
  };

  assert.doesNotThrow(
    () => new CloudHistoryController(api, stateAdapter, {
      chatPageSize: 100,
      messagePageSize: 200,
    }),
  );
  assert.throws(
    () => new CloudHistoryController(api, stateAdapter, { chatPageSize: 0 }),
    /chat page sizes must be between 1 and 100/,
  );
  assert.throws(
    () => new CloudHistoryController(api, stateAdapter, { chatPageSize: 101 }),
    /chat page sizes must be between 1 and 100/,
  );
  assert.throws(
    () => new CloudHistoryController(api, stateAdapter, { messagePageSize: 201 }),
    /message page sizes must be between 1 and 200/,
  );
});

test('pruneChatHistory bounds conversational history to maxMessages sliding window', async () => {
  const { pruneChatHistory } = await import('../../utils/chat-context.ts');
  const conversation = Array.from({ length: 30 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `Message ${index}`,
  }));

  const pruned = pruneChatHistory(conversation, 10, 2);
  assert.equal(pruned.length, 10);
  assert.equal(pruned[0].content, 'Message 20');
  assert.equal(pruned[pruned.length - 1].content, 'Message 29');
});

test('pruneChatHistory strips deep research step blocks and thoughts from older turns', async () => {
  const { pruneChatHistory } = await import('../../utils/chat-context.ts');
  const conversation = [
    {
      role: 'user',
      content: 'Who created the transformer architecture?',
    },
    {
      role: 'assistant',
      content: '<think>Let me look up the authors</think>```deepresearch\n<research-step type="search" status="completed" />\n```<researchTime>12.4</researchTime>The authors are Vaswani et al.',
    },
    {
      role: 'user',
      content: 'What year was it published?',
    },
    {
      role: 'assistant',
      content: 'It was published in 2017.',
    },
    {
      role: 'user',
      content: 'What are their current roles?',
    },
  ];

  const pruned = pruneChatHistory(conversation, 10, 2);
  assert.equal(pruned.length, 5);

  // Older turn should have <think>, ```deepresearch, and <researchTime> stripped
  assert.equal(pruned[1].content, 'The authors are Vaswani et al.');

  // Immediate recent turns remain intact
  assert.equal(pruned[3].content, 'It was published in 2017.');
  assert.equal(pruned[4].content, 'What are their current roles?');
});

test('pruneChatHistory preserves media attachments only for recent window', async () => {
  const { pruneChatHistory } = await import('../../utils/chat-context.ts');
  const conversation = [
    {
      role: 'user',
      content: 'Old image',
      images: ['data:image/png;base64,old...'],
    },
    {
      role: 'assistant',
      content: 'I see the old image.',
    },
    {
      role: 'user',
      content: 'Recent image',
      images: ['data:image/png;base64,new...'],
    },
  ];

  const pruned = pruneChatHistory(conversation, 10, 1);
  assert.equal(pruned[0].images, undefined);
  assert.deepEqual(pruned[2].images, ['data:image/png;base64,new...']);
});

