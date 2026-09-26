import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  ChatStreamDecoder,
  encodeChatStreamContent,
  encodeChatStreamError,
} from '../streaming/chat-stream-protocol.ts';

const rootDir = resolve(process.cwd());

test('Slice 04: encodeChatStreamError produces typed SSE error frame without content event', () => {
  const wire = encodeChatStreamError('The model response could not be completed. Please try again.');
  assert.match(wire, /^event: error\n/);
  assert.match(wire, /"The model response could not be completed\. Please try again\."/);
  assert.ok(!wire.includes('event: content'));
});

test('Slice 04: ChatStreamDecoder parses error frames into typed error events without token bleeding', () => {
  const decoder = new ChatStreamDecoder();
  const wire = [
    encodeChatStreamContent('First part of answer. '),
    encodeChatStreamContent('Second part. '),
    encodeChatStreamError('The model response could not be completed. Please try again.'),
  ].join('');

  const events = decoder.push(wire);
  assert.equal(events.length, 3);
  assert.deepEqual(events[0], { type: 'content', content: 'First part of answer. ' });
  assert.deepEqual(events[1], { type: 'content', content: 'Second part. ' });
  assert.deepEqual(events[2], {
    type: 'error',
    error: 'The model response could not be completed. Please try again.',
  });

  // Verify that an error frame cannot be coerced or mistaken for content
  const contentEvents = events.filter((e) => e.type === 'content');
  assert.equal(contentEvents.length, 2);
  const combinedText = contentEvents.map((e) => e.content).join('');
  assert.equal(combinedText, 'First part of answer. Second part. ');
  assert.ok(!combinedText.includes('could not be completed'));
  assert.ok(!combinedText.includes('⚠️'));
});

test('Slice 04: stream-response.ts enforces safe error frames and never emits raw error content', () => {
  const filePath = resolve(rootDir, 'app/api/chat/_lib/stream-response.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Must not emit raw error prefixes as content
  assert.ok(
    !source.includes("emit(`\\n\\n⚠️ Error:"),
    'stream-response.ts must NOT call emit with raw error banner',
  );
  assert.ok(
    !source.includes("emit('\\n\\n⚠️ Error:"),
    'stream-response.ts must NOT call emit with raw error banner',
  );
  assert.ok(
    !source.includes("emit(`\\n\\n⚠️ An error occurred:"),
    'stream-response.ts must NOT call emit with raw error banner',
  );
  assert.ok(
    !source.includes("emit('\\n\\n⚠️ An error occurred:"),
    'stream-response.ts must NOT call emit with raw error banner',
  );

  // Must use encodeChatStreamError
  assert.ok(
    source.includes('encodeChatStreamError'),
    'stream-response.ts must encode typed error frames via encodeChatStreamError',
  );

  // When part.type === 'error', must throw rather than emitting
  assert.match(
    source,
    /part\.type === 'error'[\s\S]*?throw part\.error instanceof Error/,
    'stream-response.ts must throw on error part so stream halts without polluting content',
  );
});

test('Slice 04: app/api/chat/route.ts sanitizes 500 and model initialization error responses', () => {
  const filePath = resolve(rootDir, 'app/api/chat/route.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Top-level 500 handler must not return raw error.message
  assert.ok(
    !source.includes('{ error: error.message ||'),
    'app/api/chat/route.ts must NOT return raw error.message in 500 response',
  );
  assert.ok(
    source.includes('An unexpected error occurred while processing the chat request.'),
    'app/api/chat/route.ts must return a sanitized error message on 500',
  );

  // Model creation handler must not return raw error.message
  assert.ok(
    source.includes('The requested model service could not be initialized.'),
    'app/api/chat/route.ts must return a sanitized error message on model creation failure',
  );
});

test('Slice 04: use-chat-streaming.ts does NOT mutate accumulatedContent with connection error text', () => {
  const filePath = resolve(rootDir, 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts');
  const source = readFileSync(filePath, 'utf-8');

  // Must not append Connection Error banner to accumulatedContent
  assert.ok(
    !source.includes('accumulatedContent += `\\n\\n⚠️ Connection Error:'),
    'use-chat-streaming.ts must NOT append Connection Error banner to accumulatedContent',
  );
  assert.ok(
    !source.includes("accumulatedContent += '\\n\\n⚠️ Connection Error:"),
    'use-chat-streaming.ts must NOT append Connection Error banner to accumulatedContent',
  );

  // Must have sanitizeClientErrorMessage
  assert.ok(
    source.includes('sanitizeClientErrorMessage'),
    'use-chat-streaming.ts must sanitize client error messages before setting UI error',
  );
});

test('Slice 04: research routes and stream handlers sanitize error messages', () => {
  const routePath = resolve(rootDir, 'app/api/chat/research/route.ts');
  const routeSource = readFileSync(routePath, 'utf-8');
  assert.ok(
    !routeSource.includes('{ error: msg }'),
    'app/api/chat/research/route.ts must NOT return raw error string in 400/500 responses',
  );

  const streamPath = resolve(rootDir, 'app/api/chat/research/_lib/stream-response.ts');
  const streamSource = readFileSync(streamPath, 'utf-8');
  assert.ok(
    !streamSource.includes("emit(`\\n\\n⚠️ Error:"),
    'app/api/chat/research/_lib/stream-response.ts must NOT emit raw error text as content',
  );
  assert.ok(
    streamSource.includes('encodeChatStreamError'),
    'app/api/chat/research/_lib/stream-response.ts must use encodeChatStreamError',
  );
});
