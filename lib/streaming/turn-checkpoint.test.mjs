import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKPOINT_STALE_AFTER_MS, isCheckpointStale } from './turn-checkpoint.ts';

const now = Date.parse('2026-11-13T00:00:00.000Z');

test('a checkpoint that is still advancing is live', () => {
  const justNow = new Date(now - 2_000).toISOString();
  assert.equal(isCheckpointStale(justNow, now), false);
  assert.equal(isCheckpointStale(now - CHECKPOINT_STALE_AFTER_MS + 1, now), false);
});

test('a checkpoint nobody advances is stale, which is what lets a reader stop', () => {
  const old = new Date(now - CHECKPOINT_STALE_AFTER_MS - 1).toISOString();
  assert.equal(isCheckpointStale(old, now), true);
  assert.equal(isCheckpointStale(now - CHECKPOINT_STALE_AFTER_MS - 60_000, now), true);
});

test('an unparseable timestamp is treated as stale rather than trusted forever', () => {
  assert.equal(isCheckpointStale('not a date', now), true);
  assert.equal(isCheckpointStale(Number.NaN, now), true);
});
