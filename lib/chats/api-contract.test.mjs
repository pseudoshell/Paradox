import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cloudChatApiErrorSchema,
  cloudChatDeletionSchema,
  cloudChatMutationSchema,
  cloudChatPageSchema,
  cloudMessagePageSchema,
  cloudChatTurnReservationSchema,
} from './api-contract.ts';

const CHAT_ID = '01900000-0000-7000-8000-0000000060c1';
const MESSAGE_ID = '01900000-0000-7000-8000-0000000060d1';
const RUN_ID = '01900000-0000-7000-8000-0000000060f1';

test('validates a metadata-minimized cloud chat page', () => {
  const page = cloudChatPageSchema.parse({
    chats: [{
      archivedAt: null,
      branchAtPosition: null,
      createdAt: '2026-08-03T10:00:00.000Z',
      id: CHAT_ID,
      mode: 'chat',
      modelId: 'test-model',
      parentChatId: null,
      title: 'Test chat',
      updatedAt: '2026-08-03T10:01:00.000Z',
    }],
    nextCursor: 'cursor-value',
  });
  assert.equal(page.chats[0].id, CHAT_ID);
  assert.equal('workspaceId' in page.chats[0], false);
});

test('validates minimized lifecycle mutation responses', () => {
  const chat = {
    archivedAt: null,
    branchAtPosition: null,
    createdAt: '2026-08-03T10:00:00.000Z',
    id: CHAT_ID,
    mode: 'chat',
    modelId: 'test-model',
    parentChatId: null,
    title: 'Renamed chat',
    updatedAt: '2026-08-03T10:01:00.000Z',
  };
  assert.equal(cloudChatMutationSchema.parse({ chat }).chat.title, 'Renamed chat');
  assert.equal(
    cloudChatDeletionSchema.parse({ deletedChatId: CHAT_ID }).deletedChatId,
    CHAT_ID,
  );
  assert.throws(() => cloudChatDeletionSchema.parse({
    deletedChatId: CHAT_ID,
    workspaceId: '01900000-0000-7000-8000-0000000060b1',
  }));
});

test('validates ordered cloud message pages', () => {
  const page = cloudMessagePageSchema.parse({
    messages: [{
      attachmentDescriptors: [],
      chatId: CHAT_ID,
      completedAt: '2026-08-03T10:00:02.000Z',
      content: 'Hello',
      createdAt: '2026-08-03T10:00:01.000Z',
      errorCode: null,
      errorMessage: null,
      id: MESSAGE_ID,
      position: 0,
      role: 'user',
      sourceDescriptors: [],
      status: 'completed',
      updatedAt: '2026-08-03T10:00:02.000Z',
    }],
    nextPosition: null,
    previousPosition: null,
  });
  assert.equal(page.messages[0].position, 0);
});

test('rejects response fields outside the public contract', () => {
  assert.throws(() => cloudChatPageSchema.parse({
    chats: [{
      archivedAt: null,
      branchAtPosition: null,
      createdAt: '2026-08-03T10:00:00.000Z',
      id: CHAT_ID,
      mode: 'chat',
      modelId: 'test-model',
      parentChatId: null,
      title: 'Test chat',
      updatedAt: '2026-08-03T10:01:00.000Z',
      workspaceId: '01900000-0000-7000-8000-0000000060b1',
    }],
    nextCursor: null,
  }));
});

test('accepts only sanitized structured API errors', () => {
  const error = cloudChatApiErrorSchema.parse({
    code: 'CHAT_FORBIDDEN',
    message: 'Chat access is not permitted.',
    request_id: '01900000-0000-7000-8000-0000000060e1',
    retryable: false,
  });
  assert.equal(error.code, 'CHAT_FORBIDDEN');
  assert.throws(() => cloudChatApiErrorSchema.parse({
    ...error,
    database_detail: 'private detail',
  }));
});

test('validates a minimized idempotent turn reservation receipt', () => {
  const receipt = cloudChatTurnReservationSchema.parse({
    createdAt: '2026-08-03T10:00:00.000Z',
    initialEventId: '01900000-0000-7000-8000-0000000060e1',
    initialEventSequence: 1,
    outputMessageId: MESSAGE_ID,
    outputMessagePosition: 3,
    replayed: false,
    requestMessageId: '01900000-0000-7000-8000-0000000060d2',
    requestMessagePosition: 2,
    runId: RUN_ID,
    runStatus: 'queued',
  });
  assert.equal(receipt.runId, RUN_ID);
  assert.equal(receipt.replayed, false);
  assert.throws(() => cloudChatTurnReservationSchema.parse({
    ...receipt,
    workspaceId: '01900000-0000-7000-8000-0000000060b1',
  }));
});
