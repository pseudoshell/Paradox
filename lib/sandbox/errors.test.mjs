import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySandboxFailure, isSandboxFailure, sandboxFailure } from './errors.ts';

test('Sandbox errors: provider codes map onto what the model can act on', () => {
  const cases = {
    machine_cooldown: 'computer_cooldown',
    missing_api_key: 'computer_unavailable',
    invalid_key: 'computer_unavailable',
    no_capacity: 'computer_busy',
    not_found: 'computer_missing',
    permission_denied: 'computer_denied',
    quota_exceeded: 'computer_limit',
  };
  for (const [vendorCode, expected] of Object.entries(cases)) {
    assert.equal(classifySandboxFailure({ code: vendorCode }).code, expected, vendorCode);
  }
  assert.equal(classifySandboxFailure(new Error('boom')).code, 'computer_unavailable');
  assert.equal(classifySandboxFailure(null).code, 'computer_unavailable');
});

test('Sandbox errors: a cooldown keeps its retry hint', () => {
  const failure = classifySandboxFailure({ code: 'machine_cooldown', retryAfterSeconds: 42.4 });
  assert.equal(failure.retryAfterSeconds, 43);
  assert.equal(classifySandboxFailure({ code: 'machine_cooldown' }).retryAfterSeconds, null);
  assert.equal(classifySandboxFailure({ code: 'machine_cooldown', retryAfterSeconds: -1 }).retryAfterSeconds, null);
});

test('Sandbox errors: failures are readable by the model and never throw', () => {
  const failure = sandboxFailure('computer_busy');
  assert.equal(failure.code, 'computer_busy');
  assert.match(failure.message, /busy/i);
  assert.equal(isSandboxFailure(failure), true);
  assert.equal(isSandboxFailure({}), false);
  assert.equal(isSandboxFailure(new Error('x')), false);
});
