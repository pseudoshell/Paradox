import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendCloudChatHistory,
  mergeCloudMessagePage,
  removeCloudChat,
  replaceCloudChatHistory,
  upsertCloudChat,
} from './client-state.ts';

const CHAT_ID = '01900000-0000-7000-8000-0000000060c1';
const OTHER_CHAT_ID = '01900000-0000-7000-8000-0000000060c2';

function chat(id, title = `Chat ${id.at(-1)}`) {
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

function message(position, overrides = {}) {
  return {
    attachmentDescriptors: [],
    chatId: CHAT_ID,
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

test('replaces and extends chat history without duplicate cloud IDs', () => {
  const first = replaceCloudChatHistory({
    chats: [chat(CHAT_ID)],
    nextCursor: 'page-2',
  });
  const next = appendCloudChatHistory(first, {
    chats: [chat(CHAT_ID, 'stale duplicate'), chat(OTHER_CHAT_ID)],
    nextCursor: null,
  });

  assert.deepEqual(next.chats.map(({ id }) => id), [CHAT_ID, OTHER_CHAT_ID]);
  assert.equal(next.chats[0].title, `Chat ${CHAT_ID.at(-1)}`);
  assert.equal(next.nextCursor, null);
});

test('reconciles chat mutations at the front and removes deleted chats', () => {
  const state = replaceCloudChatHistory({
    chats: [chat(CHAT_ID), chat(OTHER_CHAT_ID)],
    nextCursor: null,
  });
  const renamed = upsertCloudChat(state, chat(OTHER_CHAT_ID, 'Renamed'));
  const deleted = removeCloudChat(renamed, CHAT_ID);

  assert.deepEqual(renamed.chats.map(({ id }) => id), [OTHER_CHAT_ID, CHAT_ID]);
  assert.equal(renamed.chats[0].title, 'Renamed');
  assert.deepEqual(deleted.chats.map(({ id }) => id), [OTHER_CHAT_ID]);
});

test('creates a recent timeline and prepends overlapping older pages', () => {
  const recent = mergeCloudMessagePage(null, CHAT_ID, {
    messages: [message(2), message(3), message(4)],
    nextPosition: null,
    previousPosition: 2,
  }, 'replace');
  const older = mergeCloudMessagePage(recent, CHAT_ID, {
    messages: [message(0), message(1), message(2, { content: 'Authoritative 2' })],
    nextPosition: null,
    previousPosition: null,
  }, 'prepend');

  assert.deepEqual(older.messages.map(({ position }) => position), [0, 1, 2, 3, 4]);
  assert.equal(older.messages[2].content, 'Authoritative 2');
  assert.equal(older.previousPosition, null);
  assert.equal(older.nextPosition, null);
});

test('appends forward pages while preserving the backward cursor', () => {
  const initial = mergeCloudMessagePage(null, CHAT_ID, {
    messages: [message(0), message(1)],
    nextPosition: 1,
    previousPosition: null,
  }, 'replace');
  const appended = mergeCloudMessagePage(initial, CHAT_ID, {
    messages: [message(2), message(3)],
    nextPosition: 3,
    previousPosition: null,
  }, 'append');

  assert.deepEqual(appended.messages.map(({ position }) => position), [0, 1, 2, 3]);
  assert.equal(appended.nextPosition, 3);
  assert.equal(appended.previousPosition, null);
});

test('rejects cross-chat, unordered, and uninitialized page merges', () => {
  assert.throws(
    () => mergeCloudMessagePage(null, CHAT_ID, {
      messages: [message(0, { chatId: OTHER_CHAT_ID })],
      nextPosition: null,
      previousPosition: null,
    }, 'replace'),
    /different chat/,
  );
  assert.throws(
    () => mergeCloudMessagePage(null, CHAT_ID, {
      messages: [message(1), message(0)],
      nextPosition: null,
      previousPosition: null,
    }, 'replace'),
    /strictly ordered/,
  );
  assert.throws(
    () => mergeCloudMessagePage(null, CHAT_ID, {
      messages: [message(0)],
      nextPosition: null,
      previousPosition: null,
    }, 'prepend'),
    /must be replaced/,
  );
});
