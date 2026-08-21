import assert from 'node:assert/strict';
import test from 'node:test';

import { calculateWindowStartMs, parseRateLimitWindowMs } from './types.ts';

test('parseRateLimitWindowMs accurately converts window identifiers to milliseconds', () => {
  assert.equal(parseRateLimitWindowMs('1s'), 1000);
  assert.equal(parseRateLimitWindowMs('10s'), 10000);
  assert.equal(parseRateLimitWindowMs('1m'), 60000);
  assert.equal(parseRateLimitWindowMs('1h'), 3600000);
  assert.equal(parseRateLimitWindowMs('1d'), 86400000);
});

test('calculateWindowStartMs floors timestamp to fixed bucket boundary', () => {
  const now = 1723000045678; // timestamp
  const windowMs = 60000; // 1 minute window
  const expectedBoundary = 1723000020000;

  const start = calculateWindowStartMs(now, windowMs);
  assert.equal(start % windowMs, 0);
  assert.ok(start <= now);
});

test('calculateWindowStartMs throws RangeError on invalid window duration', () => {
  assert.throws(
    () => calculateWindowStartMs(Date.now(), 0),
    (err) => err instanceof RangeError,
  );
});
