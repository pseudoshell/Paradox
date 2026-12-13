import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySandboxFailure, isSandboxFailure, sandboxFailure } from './errors.ts';

test('Sandbox errors: provider codes map onto what the model can act on', () => {
  const cases = {
    machine_cooldown: 'computer_cooldown',
    missing_api_key: 'computer_key_missing',
    invalid_key: 'computer_key_invalid',
    expired_key: 'computer_key_invalid',
    revoked_key: 'computer_key_invalid',
    no_capacity: 'computer_busy',
    not_found: 'computer_missing',
    permission_denied: 'computer_denied',
    quota_exceeded: 'computer_quota',
    credit_exhausted: 'computer_account_blocked',
    payment_method_required: 'computer_account_blocked',
    invite_required: 'computer_account_blocked',
  };
  for (const [vendorCode, expected] of Object.entries(cases)) {
    assert.equal(classifySandboxFailure({ code: vendorCode }).code, expected, vendorCode);
  }
  assert.equal(classifySandboxFailure(new Error('boom')).code, 'computer_unavailable');
  assert.equal(classifySandboxFailure(null).code, 'computer_unavailable');
});

test('Sandbox errors: a bad key and a spent plan tell the user what to do', () => {
  const invalid = classifySandboxFailure({ code: 'revoked_key' });
  assert.equal(invalid.code, 'computer_key_invalid');
  assert.match(invalid.message, /Settings/);

  const missing = sandboxFailure('computer_key_missing');
  assert.match(missing.message, /Add an Instabox key/i);

  const quota = classifySandboxFailure({ code: 'quota_exceeded' });
  assert.equal(quota.code, 'computer_quota');

  // A brand-new Instabox account usually fails here: no card, no invite.
  const blocked = classifySandboxFailure({
    code: 'payment_method_required',
    message: 'A free workspace has no card on file, so its machines cannot run.',
  });
  assert.equal(blocked.code, 'computer_account_blocked');
  // The vendor's own sentence is what tells the person which step to take.
  assert.match(blocked.message, /card on file/i);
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
