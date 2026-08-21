import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRateLimitHeaders } from './rate-limit-headers.ts';

test('buildRateLimitHeaders formats standard rate limit HTTP response headers', () => {
  const mockResult = {
    allowed: false,
    currentHits: 11,
    maxHits: 10,
    resetAtMs: 1723000060000,
    retryAfterSeconds: 45,
  };

  const headers = buildRateLimitHeaders(mockResult);
  assert.equal(headers['X-RateLimit-Limit'], '10');
  assert.equal(headers['X-RateLimit-Remaining'], '0');
  assert.equal(headers['X-RateLimit-Reset'], '1723000060');
  assert.equal(headers['Retry-After'], '45');
});
