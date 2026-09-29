import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEquivalentActiveUserMessage,
  reconcileActiveUserMessage,
  readStoredActiveTurnUserMessage,
} from './active-turn-restore.ts';

const OPTIMISTIC_ID = 1738900000000; // Date.now() number, used by the pre-refresh tab
const PERSISTED_ID = 'a3f2c1d4-0000-4000-8000-000000000001'; // UUID string, assigned by Postgres
const PLACEHOLDER_ID = 'a3f2c1d4-0000-4000-8000-00000000aaaa';

test('reconcile appends the active user message when the list is empty', () => {
  const candidate = { id: OPTIMISTIC_ID, role: 'user', content: 'didnt they launch something called dots?' };
  const result = reconcileActiveUserMessage([], candidate);
  assert.equal(result.length, 1);
  assert.equal(result[0], candidate);
});

test('reconcile is idempotent when both restore paths race (same numeric id)', () => {
  const candidate = { id: OPTIMISTIC_ID, role: 'user', content: 'hello world' };
  const first = reconcileActiveUserMessage([], candidate);
  const second = reconcileActiveUserMessage(first, candidate);
  assert.equal(second.length, 1, 're-applying the same candidate must not duplicate');
  assert.equal(second, first, 'no-op must return the same array reference to avoid a re-render');
});

test('reconcile is idempotent across the local/cloud id boundary (UUID vs Date.now)', () => {
  // The history loader sees the persisted row (UUID) while the auto-resume hook restores
  // the optimistic copy (number). Same logical message; ids can never compare equal.
  const persisted = { id: PERSISTED_ID, role: 'user', content: 'announcements from openai devday today' };
  const optimistic = { id: OPTIMISTIC_ID, role: 'user', content: 'announcements from openai devday today' };

  const result = reconcileActiveUserMessage([persisted], optimistic);
  assert.equal(result.length, 1, 'cross-representation duplicate must be suppressed');
  assert.equal(result[0], persisted, 'the persisted row must win, not the optimistic copy');
});

test('REGRESSION: reservation placeholder after the user row must not re-append the pill', () => {
  // A turn reservation writes [user, assistant(status=streaming, content='')] in ONE
  // transaction. The tail is therefore the ASSISTANT, not the user, so a tail-only check
  // wrongly concluded the pill was missing and appended it a second time. This is the
  // exact shape that produced the duplicated query pill in production.
  const cloud = [
    { id: PERSISTED_ID, role: 'user', content: 'list all stuff at dev day', position: 4 },
    { id: PLACEHOLDER_ID, role: 'assistant', content: '', position: 5, status: 'streaming' },
  ];
  const optimistic = { id: OPTIMISTIC_ID, role: 'user', content: 'list all stuff at dev day', position: 4 };

  const result = reconcileActiveUserMessage(cloud, optimistic);
  assert.equal(result.length, 2, 'must not append a second pill behind the placeholder');
  assert.equal(result, cloud, 'no-op must preserve array identity');
});

test('de-duplicates by text when the cloud is AHEAD of the optimistic position', () => {
  // Dexie primes messages with index positions while the cloud uses real ones, so the
  // optimistic position is often numerically behind the persisted row. Text must win
  // here, otherwise the pill is re-appended behind the assistant placeholder.
  const cloud = [
    { id: PERSISTED_ID, role: 'user', content: 'what changed in the api?', position: 50 },
    { id: PLACEHOLDER_ID, role: 'assistant', content: 'partial', position: 51 },
  ];
  const optimistic = { id: OPTIMISTIC_ID, role: 'user', content: 'what changed in the api?', position: 2 };

  assert.equal(reconcileActiveUserMessage(cloud, optimistic).length, 2);
});

test('appends when the cloud is far BEHIND the optimistic position', () => {
  // Symmetric case: the optimistic position is far ahead of anything the cloud holds,
  // which means the active turn genuinely is not persisted yet. Appending is correct,
  // and collapsing here would drop the user's in-flight question.
  const cloud = [
    { id: PERSISTED_ID, role: 'user', content: 'what changed in the api?', position: 0 },
    { id: PLACEHOLDER_ID, role: 'assistant', content: 'done', position: 1 },
  ];
  const optimistic = { id: OPTIMISTIC_ID, role: 'user', content: 'what changed in the api?', position: 97 };

  const result = reconcileActiveUserMessage(cloud, optimistic);
  assert.equal(result.length, 3);
  assert.equal(result[2], optimistic);
});

test('reconcile tolerates surrounding whitespace differences', () => {
  const persisted = { id: PERSISTED_ID, role: 'user', content: '  hello  ' };
  const optimistic = { id: OPTIMISTIC_ID, role: 'user', content: 'hello' };
  assert.equal(reconcileActiveUserMessage([persisted], optimistic).length, 1);
});

test('reconcile still appends when the tail is a different message', () => {
  const list = [{ id: PERSISTED_ID, role: 'assistant', content: 'an answer' }];
  const candidate = { id: OPTIMISTIC_ID, role: 'user', content: 'a follow-up question' };
  const result = reconcileActiveUserMessage(list, candidate);
  assert.equal(result.length, 2);
  assert.equal(result[1], candidate);
});

test('reconcile appends a genuinely repeated question asked later in the chat', () => {
  // The same question twice must render twice. The position guard is what keeps the
  // earlier copy from swallowing the new turn.
  const firstAsk = { id: PERSISTED_ID, role: 'user', content: 'what is the speed of light?', position: 0 };
  const answer = { id: PLACEHOLDER_ID, role: 'assistant', content: 'fast', position: 1 };
  const secondAsk = { id: OPTIMISTIC_ID, role: 'user', content: 'what is the speed of light?', position: 2 };

  const withHistory = reconcileActiveUserMessage([firstAsk, answer], secondAsk);
  assert.equal(withHistory.length, 3, 'the repeated question must not be deduped away');
  assert.equal(withHistory[2], secondAsk);

  const deduped = reconcileActiveUserMessage(withHistory, secondAsk);
  assert.equal(deduped.length, 3, 'and must not duplicate itself when re-applied');
});

test('reconcile never appends an assistant candidate', () => {
  const list = [{ id: PERSISTED_ID, role: 'user', content: 'hi' }];
  const result = reconcileActiveUserMessage(list, { id: 'x', role: 'assistant', content: 'hi' });
  assert.equal(result, list, 'assistant content must never be treated as a query pill');
});

test('reconcile returns the original reference for a null candidate', () => {
  const list = [{ id: PERSISTED_ID, role: 'user', content: 'hi' }];
  assert.equal(reconcileActiveUserMessage(list, null), list);
  assert.equal(reconcileActiveUserMessage(list, undefined), list);
});

test('isEquivalentActiveUserMessage requires a non-empty body', () => {
  // Guards against an empty-content pill matching every other empty-content message.
  assert.equal(
    isEquivalentActiveUserMessage(
      { id: 1, role: 'user', content: '' },
      { id: 2, role: 'user', content: '   ' },
    ),
    false,
  );
});

test('isEquivalentActiveUserMessage handles null inputs', () => {
  assert.equal(isEquivalentActiveUserMessage(null, { id: 1, role: 'user', content: 'a' }), false);
  assert.equal(isEquivalentActiveUserMessage({ id: 1, role: 'user', content: 'a' }, null), false);
});

test('readStoredActiveTurnUserMessage returns null without a browser or chat id', () => {
  assert.equal(readStoredActiveTurnUserMessage(null), null);
  assert.equal(readStoredActiveTurnUserMessage(undefined), null);
  // No globalThis.window in plain node, so the SSR path must degrade to null.
  assert.equal(readStoredActiveTurnUserMessage('chat-1'), null);
});
