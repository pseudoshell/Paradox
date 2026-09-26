import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChatApiRequestError,
  decodeChatCursor,
  encodeChatCursor,
  parseChatListSearchParams,
  parseMessageListSearchParams,
} from './pagination.ts';

const CHAT_ID = '01900000-0000-7000-8000-0000000060c1';

test('round-trips a versioned opaque chat cursor', () => {
  const cursor = {
    id: CHAT_ID,
    updatedAt: '2026-08-03T10:00:00.000Z',
  };
  assert.deepEqual(decodeChatCursor(encodeChatCursor(cursor)), cursor);
});

test('applies bounded chat history defaults and parses a cursor', () => {
  const encoded = encodeChatCursor({
    id: CHAT_ID,
    updatedAt: '2026-08-03T10:00:00.000Z',
  });
  assert.deepEqual(
    parseChatListSearchParams(
      new URLSearchParams(`cursor=${encoded}&include_archived=true&limit=25`),
    ),
    {
      cursor: {
        id: CHAT_ID,
        updatedAt: '2026-08-03T10:00:00.000Z',
      },
      includeArchived: true,
      limit: 25,
    },
  );
});

test('rejects malformed, repeated, unknown, and unbounded chat queries', () => {
  for (const query of [
    'cursor=not_base64!',
    'limit=101',
    'limit=20&limit=30',
    'offset=10',
    'include_archived=1',
  ]) {
    assert.throws(
      () => parseChatListSearchParams(new URLSearchParams(query)),
      ChatApiRequestError,
    );
  }
});

test('parses forward and backward message position pagination', () => {
  assert.deepEqual(
    parseMessageListSearchParams(
      new URLSearchParams('after_position=49&limit=150'),
      CHAT_ID,
    ),
    {
      afterPosition: 49,
      chatId: CHAT_ID,
      direction: 'forward',
      limit: 150,
    },
  );
  assert.deepEqual(
    parseMessageListSearchParams(
      new URLSearchParams('before_position=latest&limit=20'),
      CHAT_ID,
    ),
    {
      beforePosition: null,
      chatId: CHAT_ID,
      direction: 'backward',
      limit: 20,
    },
  );
  assert.deepEqual(
    parseMessageListSearchParams(
      new URLSearchParams('before_position=50&limit=20'),
      CHAT_ID,
    ).beforePosition,
    50,
  );
  assert.throws(
    () => parseMessageListSearchParams(
      new URLSearchParams('after_position=-2'),
      CHAT_ID,
    ),
    ChatApiRequestError,
  );
  assert.throws(
    () => parseMessageListSearchParams(
      new URLSearchParams('after_position=2&before_position=3'),
      CHAT_ID,
    ),
    ChatApiRequestError,
  );
});

test('parses q search query parameter with trimming and bounds', () => {
  assert.deepEqual(
    parseChatListSearchParams(new URLSearchParams('q=DeepMind%20Gemini&limit=10')),
    {
      cursor: null,
      includeArchived: false,
      limit: 10,
      query: 'DeepMind Gemini',
    },
  );
  assert.deepEqual(
    parseChatListSearchParams(new URLSearchParams('q=%20%20%20')),
    {
      cursor: null,
      includeArchived: false,
      limit: 20,
    },
  );
});
