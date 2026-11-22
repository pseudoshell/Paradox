import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The caret under an answer is drawn from the `streaming-message` class, and that
// class comes from `streamingMessage`, not from the message. So any path that
// finishes a turn without releasing that slot leaves a cursor blinking under a
// finished answer. These guard the invariant.

const streamingSource = readFileSync(
  join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-streaming.ts'),
  'utf8',
);
const pageSource = readFileSync(
  join(process.cwd(), 'app/(main)/chat/[[...chatId]]/page.tsx'),
  'utf8',
);
const historySource = readFileSync(
  join(process.cwd(), 'app/(main)/chat/[[...chatId]]/_hooks/use-chat-history-state.ts'),
  'utf8',
);

test('the caret is released before the answer is appended', () => {
  const completionStart = streamingSource.indexOf('// 1. Instant UI completion');
  const appendIndex = streamingSource.indexOf('setMessages(previous => {', completionStart);
  const releaseIndex = streamingSource.indexOf('setStreamingMessage(null);', completionStart);

  assert.ok(completionStart > 0 && appendIndex > completionStart, 'completion must append the answer');
  assert.ok(releaseIndex > 0 && releaseIndex < appendIndex, 'the streaming slot must be released first');
});

test('a session refresh mid-turn releases the caret instead of bailing with it set', () => {
  const marker = streamingSource.indexOf('A session refresh mid-turn.');
  assert.ok(marker > 0, 'the completion bail must explain why it clears');
  const block = streamingSource.slice(marker, marker + 400);
  assert.ok(
    block.includes('setStreamingMessage(null)'),
    'the auth-generation bail must clear the streaming slot',
  );
});

test('a failed run refetch releases the caret', () => {
  const failureIndex = historySource.indexOf('The refetch failed, so the turn cannot be shown as live');
  assert.ok(failureIndex > 0, 'the run-resume failure path must be handled');
  assert.ok(
    historySource.slice(failureIndex, failureIndex + 400).includes('setStreamingMessage(null)'),
    'that path must clear the streaming slot',
  );
});

test('the page holds the invariant that a streaming slot means a live turn', () => {
  assert.ok(
    pageSource.includes('const settledTwin = messages.some('),
    'a slot duplicating a settled answer must be dropped',
  );
  assert.ok(
    pageSource.includes('paradox:active-turn:${chatId}') && pageSource.includes('if (isLoadingRef.current) return;'),
    'a slot with no local turn and no active-turn marker must be dropped',
  );
});
