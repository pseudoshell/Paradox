import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAppendMessageCommand } from './validation.ts';
import { cloudMessageSchema } from './api-contract.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const chatId = '01900000-0000-7000-8000-000000000001';
const messageId = '01900000-0000-7000-8000-000000000002';

test('parseAppendMessageCommand correctly parses modelId when provided', () => {
  const result = parseAppendMessageCommand(
    {
      chatId,
      content: 'This is a test answer from Claude.',
      role: 'assistant',
      modelId: 'claude-3-5-sonnet',
    },
    messageId,
  );

  assert.equal(result.chatId, chatId);
  assert.equal(result.messageId, messageId);
  assert.equal(result.role, 'assistant');
  assert.equal(result.modelId, 'claude-3-5-sonnet');
  assert.equal(result.content, 'This is a test answer from Claude.');
});

test('parseAppendMessageCommand works without modelId for backward compatibility', () => {
  const result = parseAppendMessageCommand(
    {
      chatId,
      content: 'Legacy answer without model',
      role: 'assistant',
    },
    messageId,
  );

  assert.equal(result.chatId, chatId);
  assert.equal(result.messageId, messageId);
  assert.equal(result.role, 'assistant');
  assert.equal(result.modelId, undefined);
});

test('cloudMessageSchema validates messages with modelId and without modelId', () => {
  const withModel = {
    attachmentDescriptors: [],
    chatId,
    completedAt: null,
    content: 'Response with modelId',
    createdAt: '2026-09-27T10:00:00.000Z',
    errorCode: null,
    errorMessage: null,
    id: messageId,
    modelId: 'gemini-2.5-flash',
    position: 1,
    role: 'assistant',
    sourceDescriptors: [],
    status: 'completed',
    updatedAt: '2026-09-27T10:00:00.000Z',
  };

  const parsedWithModel = cloudMessageSchema.parse(withModel);
  assert.equal(parsedWithModel.modelId, 'gemini-2.5-flash');

  const withoutModel = {
    attachmentDescriptors: [],
    chatId,
    completedAt: null,
    content: 'Legacy response with null modelId',
    createdAt: '2026-09-27T10:00:00.000Z',
    errorCode: null,
    errorMessage: null,
    id: messageId,
    modelId: null,
    position: 0,
    role: 'user',
    sourceDescriptors: [],
    status: 'accepted',
    updatedAt: '2026-09-27T10:00:00.000Z',
  };

  const parsedWithoutModel = cloudMessageSchema.parse(withoutModel);
  assert.equal(parsedWithoutModel.modelId, null);
});

test('toCloudMessage in http.server.ts preserves modelId', () => {
  const httpServerPath = path.resolve(__dirname, 'http.server.ts');
  const content = fs.readFileSync(httpServerPath, 'utf8');
  assert.ok(content.includes('modelId: message.modelId ?? null'), 'toCloudMessage must map modelId');
});

test('migration 0052_message_model_tracking.sql exists and contains valid additive statements', () => {
  const migrationPath = path.resolve(__dirname, '../../drizzle/0052_message_model_tracking.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 0052 must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.ok(sql.includes('ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "model_id" text;'), 'Must add model_id column');
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION "public"."chat_append_message"'), 'Must update chat_append_message');
  assert.ok(sql.includes('target_model_id'), 'Must support target_model_id');
  assert.ok(sql.includes('NULL::text'), 'Must support 8-arg backward compatibility wrapper');
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.chat_append_message'), 'Must grant execute to service_role');
});

test('migration 0053_branch_and_submit_model_tracking.sql exists and contains valid additive statements', () => {
  const migrationPath = path.resolve(__dirname, '../../drizzle/0053_branch_and_submit_model_tracking.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 0053 must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION "public"."chat_submit"'), 'Must update chat_submit');
  assert.ok(sql.includes('target_model_id'), 'chat_submit must assign target_model_id to output message');
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION "public"."chat_branch"'), 'Must update chat_branch');
  assert.ok(sql.includes('message.model_id'), 'chat_branch must copy message.model_id to branch');
});

test('stream-response.ts passes modelId on both completion and interruption persistence', () => {
  const streamResponsePath = path.resolve(__dirname, '../../app/api/chat/_lib/stream-response.ts');
  const content = fs.readFileSync(streamResponsePath, 'utf8');
  assert.ok(content.includes('modelId: model ?? undefined'), 'stream-response must pass modelId to parseAppendMessageCommand');
});

test('the streaming hook preserves modelId on message state and hands it to the turn writer', () => {
  const streamingHookPath = path.resolve(__dirname, '../../app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts');
  const content = fs.readFileSync(streamingHookPath, 'utf8');
  assert.ok(content.includes('model: modelId'), 'Must store model in setMessages and db.messages');
  assert.ok(
    content.includes('persistSettledTurn({') && content.includes('modelId,'),
    'Must pass modelId to the shared turn writer',
  );

  const writerPath = path.resolve(__dirname, '../chat-stream/persist-turn.ts');
  const writer = fs.readFileSync(writerPath, 'utf8');
  assert.ok(writer.includes('modelId: input.modelId'), 'Must pass modelId to appendCloudMessage');
  assert.ok(writer.includes('model: input.modelId'), 'Must store model in db.messages');
});
