// Regression coverage for the duplicated-query-pill root cause.
//
// The defect was a data-layer double write, not a render bug: the browser and the server both
// persisted the same user turn for one submit, neither could see the other, and the result was two
// identical user rows in Postgres. The fix orders the writes so the browser commits the turn before
// the stream starts, which lets the server's authoritative hydration observe it and skip its own
// insert. These tests pin that ordering.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const read = (p) => readFileSync(resolve(root, p), 'utf8');

test('the send path commits the user turn before starting the stream', () => {
  // The user turn is the one message two writers contend for. The browser must commit it first,
  // otherwise the server-side hydration sees an empty cloud and writes a second identical row.
  // The assistant commit has no server-side counterpart and correctly stays fire-and-forget.
  const actions = read('app/(main)/chat/[[...chatId]]/_hooks/use-chat-actions.ts');

  const calls = [...actions.matchAll(/(await|void)\s+addMessageToSession\(([\s\S]{0,320}?)\);/g)];
  assert.ok(calls.length >= 3, `expected the known call sites, found ${calls.length}`);

  const userCalls = calls.filter((c) => /'user'/.test(c[2]));
  const assistantCalls = calls.filter((c) => /'assistant'/.test(c[2]));

  assert.equal(userCalls.length, 2, 'both user-turn call sites must exist');
  for (const call of userCalls) {
    assert.equal(call[1], 'await', 'the user turn must be committed, not fire-and-forget');
    assert.match(call[2], /awaitCloudAppend:\s*true/, 'user turn must await the cloud append');
  }
  for (const call of assistantCalls) {
    assert.equal(call[1], 'void', 'the assistant commit should not block the send path');
  }
});

test('the user turn is committed before the stream request in both persistent branches', () => {
  const actions = read('app/(main)/chat/[[...chatId]]/_hooks/use-chat-actions.ts');

  // New-chat branch: persist, then stream.
  const newChatAppend = actions.indexOf('await addMessageToSession(newChatId');
  const newChatStream = actions.indexOf('await current.runStreaming(', newChatAppend);
  assert.ok(newChatAppend > -1, 'new-chat branch must persist the user turn');
  assert.ok(newChatStream > newChatAppend, 'new-chat: persistence must precede the stream request');

  // Existing-chat branch: the trailing runStreaming call, after the awaited append.
  const existingAppend = actions.indexOf('await addMessageToSession(\n      current.chatId');
  const existingStream = actions.indexOf('await current.runStreaming(', existingAppend);
  assert.ok(existingAppend > -1, 'existing-chat branch must persist the user turn');
  assert.ok(existingStream > existingAppend, 'existing-chat: persistence must precede the stream request');
});

test('the awaited cloud append is bounded so a hang cannot block sending', () => {
  const history = read('hooks/use-chat-history.ts');
  assert.match(history, /CLOUD_APPEND_AWAIT_TIMEOUT_MS/);
  assert.match(history, /Promise\.race\(/, 'await must be raced against a timeout');
  assert.match(history, /awaitCloudAppend\?: boolean/);
});

test('server-side hydration is the second writer and keeps its own guard', () => {
  // Documents why ordering matters: this path bypasses the persistence service, so the browser's
  // write is the only thing that can stop it producing a duplicate.
  const hydration = read('lib/chats/server-context-hydration.server.ts');
  assert.match(hydration, /chatMessageRepository\.appendMessage/);
  assert.doesNotMatch(
    hydration,
    /chatPersistenceService\.appendMessage/,
    'hydration writes via the repository, so the service-layer check cannot protect it',
  );
  assert.match(hydration, /isAlreadyInCloud/, 'it must still skip when the turn is already committed');
});
