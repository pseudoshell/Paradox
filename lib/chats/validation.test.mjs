import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ChatValidationError,
  parseAppendMessageCommand,
  parseBranchChatRequest,
  parseChatSubmissionRequest,
  parseCreateChatCommand,
  parseListChatsQuery,
  parseListMessagesQuery,
  parseRenameChatCommand,
  parseReserveChatTurnRequest,
} from './validation.ts';
import { computeResearchSubmissionRequestHash } from './submission-hash.ts';

const chatId = '01900000-0000-7000-8000-000000002001';
const messageId = '01900000-0000-7000-8000-000000002002';

test('normalizes bounded create-chat commands', () => {
  assert.deepEqual(
    parseCreateChatCommand(
      { mode: 'chat', modelId: ' model-id ', title: ' New Chat ' },
      chatId,
    ),
    { chatId, mode: 'chat', modelId: 'model-id', title: 'New Chat' },
  );
});

test('normalizes bounded rename commands', () => {
  assert.deepEqual(
    parseRenameChatCommand({ title: ' Renamed chat ' }, chatId),
    { chatId, title: 'Renamed chat' },
  );
  assert.throws(
    () => parseRenameChatCommand({ title: ' ' }, chatId),
    ChatValidationError,
  );
  assert.throws(
    () => parseRenameChatCommand({ title: 'valid', extra: true }, chatId),
    ChatValidationError,
  );
});

test('normalizes bounded retry-stable branch requests', () => {
  const branchChatId = '01900000-0000-7000-8000-000000002004';
  assert.deepEqual(
    parseBranchChatRequest(
      { branchAtPosition: 3, branchChatId, modelId: ' model-id ' },
      chatId,
    ),
    { branchAtPosition: 3, branchChatId, modelId: 'model-id', sourceChatId: chatId },
  );
  // Auto-generates valid UUIDv7 branchChatId when omitted
  const omittedBranch = parseBranchChatRequest(
    { branchAtPosition: 3, modelId: 'model-id' },
    chatId,
  );
  assert.equal(omittedBranch.branchAtPosition, 3);
  assert.equal(omittedBranch.modelId, 'model-id');
  assert.match(omittedBranch.branchChatId, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  // Rejects UUIDv4 (non-v7) branchChatId
  assert.throws(
    () => parseBranchChatRequest(
      { branchAtPosition: 3, branchChatId: 'c9bf9e57-1685-4c89-bafb-ff5af830be8a', modelId: 'model-id' },
      chatId,
    ),
    ChatValidationError,
  );

  assert.throws(
    () => parseBranchChatRequest(
      { branchAtPosition: 2_000, branchChatId, modelId: 'model-id' },
      chatId,
    ),
    ChatValidationError,
  );
  assert.throws(
    () => parseBranchChatRequest(
      { branchAtPosition: 0, branchChatId: chatId, modelId: 'model-id' },
      chatId,
    ),
    ChatValidationError,
  );
});

test('normalizes message descriptors without accepting non-JSON values', () => {
  assert.deepEqual(
    parseAppendMessageCommand(
      {
        attachmentDescriptors: [{ mimeType: 'image/png', size: 42 }],
        chatId,
        content: 'hello',
        role: 'user',
      },
      messageId,
    ),
    {
      attachmentDescriptors: [{ mimeType: 'image/png', size: 42 }],
      chatId,
      content: 'hello',
      messageId,
      role: 'user',
      sourceDescriptors: [],
    },
  );

  assert.throws(
    () =>
      parseAppendMessageCommand(
        {
          attachmentDescriptors: [{ invalid: 1n }],
          chatId,
          content: 'hello',
          role: 'user',
        },
        messageId,
      ),
    ChatValidationError,
  );
});

test('rejects oversized content and malformed identifiers', () => {
  assert.throws(
    () =>
      parseAppendMessageCommand(
        {
          chatId,
          content: 'x'.repeat(4 * 1024 * 1024 + 1),
          role: 'assistant',
        },
        messageId,
      ),
    ChatValidationError,
  );
  assert.throws(
    () => parseListMessagesQuery({ chatId: 'not-a-uuid' }),
    ChatValidationError,
  );
});

test('applies bounded cursor-pagination defaults', () => {
  assert.deepEqual(parseListChatsQuery({}), {
    cursor: null,
    includeArchived: false,
    limit: 50,
  });
  assert.deepEqual(parseListMessagesQuery({ chatId }), {
    afterPosition: -1,
    chatId,
    direction: 'forward',
    limit: 100,
  });
  assert.deepEqual(parseListMessagesQuery({
    beforePosition: null,
    chatId,
    direction: 'backward',
    limit: 20,
  }), {
    beforePosition: null,
    chatId,
    direction: 'backward',
    limit: 20,
  });
  assert.throws(
    () => parseListChatsQuery({ limit: 101 }),
    ChatValidationError,
  );
});

test('normalizes an idempotent user-only chat submission', () => {
  assert.deepEqual(
    parseChatSubmissionRequest({
      attachmentDescriptors: [{ size: 42, type: 'image/png' }],
      chatId,
      content: '',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: ' model-id ',
      provider: 'google',
    }),
    {
      attachmentDescriptors: [{ size: 42, type: 'image/png' }],
      chatId,
      content: '',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: 'model-id',
      provider: 'google',
    },
  );
  assert.throws(
    () => parseChatSubmissionRequest({
      chatId,
      content: '',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: 'model-id',
      provider: 'Google Gemini',
    }),
    ChatValidationError,
  );
});

test('normalizes a client turn request without accepting provider authority', () => {
  assert.deepEqual(
    parseReserveChatTurnRequest({
      attachmentDescriptors: [{ size: 42, type: 'image/png' }],
      content: '',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: ' model-id ',
    }),
    {
      attachmentDescriptors: [{ size: 42, type: 'image/png' }],
      content: '',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: 'model-id',
    },
  );
  assert.throws(
    () => parseReserveChatTurnRequest({
      content: 'hello',
      idempotencyKey: '01900000-0000-7000-8000-000000002003',
      modelId: 'model-id',
      provider: 'google',
    }),
    ChatValidationError,
  );
});

test('research fingerprints bind the durable credential selection', async () => {
  const common = {
    attachmentDescriptors: [],
    chatId,
    content: 'research this',
    credentialId: null,
    credentialSource: 'platform',
    idempotencyKey: '01900000-0000-7000-8000-000000002003',
    modelId: 'model-id',
    provider: 'google',
  };
  const platformHash = await computeResearchSubmissionRequestHash(common);
  const byokHash = await computeResearchSubmissionRequestHash({
    ...common,
    credentialId: messageId,
    credentialSource: 'byok',
  });
  assert.match(platformHash, /^[0-9a-f]{64}$/);
  assert.notEqual(platformHash, byokHash);
});
