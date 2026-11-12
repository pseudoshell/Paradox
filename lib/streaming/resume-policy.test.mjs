import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RESUME_MAX_ATTEMPTS,
  isRetryableResumeFailure,
  resumeRetryDelayMs,
} from './resume-policy.ts';

test('backs off exponentially and stops growing at the cap', () => {
  assert.equal(resumeRetryDelayMs(0), 750);
  assert.equal(resumeRetryDelayMs(1), 1500);
  assert.equal(resumeRetryDelayMs(2), 3000);
  assert.equal(resumeRetryDelayMs(3), 6000);
  assert.equal(resumeRetryDelayMs(8), 8000);
  assert.equal(resumeRetryDelayMs(-2), 750);
});

test('keeps the retry budget bounded', () => {
  assert.ok(RESUME_MAX_ATTEMPTS >= 2 && RESUME_MAX_ATTEMPTS <= 6);
});

test('retries a dropped connection and nothing else', () => {
  assert.equal(isRetryableResumeFailure(new TypeError('Failed to fetch')), true);
  assert.equal(isRetryableResumeFailure(new Error('socket hang up')), true);
  assert.equal(isRetryableResumeFailure(new Error('other side closed')), true);
  assert.equal(isRetryableResumeFailure(new Error('network error')), true);
  assert.equal(isRetryableResumeFailure(new Error('Stream read timeout — connection may have been dropped')), true);
  assert.equal(isRetryableResumeFailure(new Error('socket disconnected')), true);

  assert.equal(isRetryableResumeFailure(new DOMException('aborted', 'AbortError')), false);
  assert.equal(isRetryableResumeFailure(new Error('Invalid chat stream content frame')), false);
  assert.equal(isRetryableResumeFailure(null), false);
});
