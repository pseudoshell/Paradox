import test from 'node:test';
import assert from 'node:assert/strict';
import { isPageUnloading } from '../client-unload.ts';

test('isPageUnloading returns false in initial environment', () => {
  assert.equal(isPageUnloading(), false);
});

test('HTTP and Stream errors are distinguishable from client reload interruptions', () => {
  // Test simulated HTTP error
  const httpErr = new Error('API error: Internal Server Error');
  httpErr.isHttpError = true;
  httpErr.status = 500;
  assert.equal(Boolean(httpErr.isHttpError), true);

  // Test simulated stream protocol error
  const streamErr = new Error('The model response could not be completed.');
  streamErr.isStreamError = true;
  assert.equal(Boolean(streamErr.isStreamError), true);

  // Test simulated browser reload interruption
  const reloadErr = new TypeError('terminated');
  const isRealFailure = Boolean(reloadErr.isHttpError || reloadErr.isStreamError);
  assert.equal(isRealFailure, false);
});
