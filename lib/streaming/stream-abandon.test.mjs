import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STREAM_ABANDON_GRACE_MS,
  cancelStreamAbandon,
  hasPendingStreamAbandon,
  scheduleStreamAbandon,
} from './stream-abandon.ts';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a stream nobody reads is stopped after the grace period', async () => {
  let abandoned = 0;
  scheduleStreamAbandon({
    key: 'chat-1',
    graceMs: 5,
    isStillGenerating: () => true,
    onAbandon: () => { abandoned += 1; },
  });
  assert.equal(hasPendingStreamAbandon('chat-1'), true);
  await wait(30);
  assert.equal(abandoned, 1);
  assert.equal(hasPendingStreamAbandon('chat-1'), false);
});

test('a reader that comes back cancels the pending stop', async () => {
  let abandoned = 0;
  scheduleStreamAbandon({
    key: 'chat-2',
    graceMs: 20,
    isStillGenerating: () => true,
    onAbandon: () => { abandoned += 1; },
  });
  cancelStreamAbandon('chat-2');
  await wait(60);
  assert.equal(abandoned, 0);
});

test('a turn that already finished is never aborted by a stale timer', async () => {
  let abandoned = 0;
  scheduleStreamAbandon({
    key: 'chat-3',
    graceMs: 5,
    isStillGenerating: () => false,
    onAbandon: () => { abandoned += 1; },
  });
  await wait(30);
  assert.equal(abandoned, 0);
});

test('scheduling twice keeps one timer and does not stop a flapping reader early', async () => {
  let abandoned = 0;
  const schedule = () => scheduleStreamAbandon({
    key: 'chat-4',
    graceMs: 25,
    isStillGenerating: () => true,
    onAbandon: () => { abandoned += 1; },
  });
  schedule();
  await wait(15);
  schedule();
  await wait(15);
  assert.equal(abandoned, 0, 'the second schedule restarted the window');
  await wait(40);
  assert.equal(abandoned, 1);
});

test('the default window gives a reload time to reattach', () => {
  assert.ok(STREAM_ABANDON_GRACE_MS >= 20_000, 'long enough for a reload');
  assert.ok(STREAM_ABANDON_GRACE_MS <= 120_000, 'short enough to stop paying');
});

test('cancelling an unknown stream is a no-op', () => {
  cancelStreamAbandon('never-scheduled');
  assert.equal(hasPendingStreamAbandon('never-scheduled'), false);
});
