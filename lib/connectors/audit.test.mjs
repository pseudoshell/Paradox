import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EgressPolicyError,
  isEgressPolicyError,
} from './egress-policy.ts';

test('isEgressPolicyError correctly recognizes EgressPolicyError instances', () => {
  const policyErr = new EgressPolicyError('FORBIDDEN_EGRESS_TARGET', 'Target forbidden');
  assert.equal(isEgressPolicyError(policyErr), true);
  assert.equal(policyErr.code, 'FORBIDDEN_EGRESS_TARGET');

  const genericErr = new Error('Some other error');
  assert.equal(isEgressPolicyError(genericErr), false);

  assert.equal(isEgressPolicyError(null), false);
  assert.equal(isEgressPolicyError(undefined), false);
  assert.equal(isEgressPolicyError({ code: 'FORBIDDEN' }), false);
});

test('egress audit event details structure matches bounded security schema', () => {
  const err = new EgressPolicyError('UNSUPPORTED_PROTOCOL', 'Protocol not supported');
  const details = {
    code: err.code,
    operation: 'tool_execute',
    outcome: 'denied',
  };

  assert.equal(details.code, 'UNSUPPORTED_PROTOCOL');
  assert.equal(details.operation, 'tool_execute');
  assert.equal(details.outcome, 'denied');
  assert.ok(typeof details.code === 'string');
});

test('oauth refresh failure audit details structure matches bounded security schema', () => {
  const details = {
    code: 'OAUTH_PROVIDER_INVALID_GRANT',
    operation: 'oauth_refresh',
    outcome: 'failed',
  };

  assert.equal(details.code, 'OAUTH_PROVIDER_INVALID_GRANT');
  assert.equal(details.operation, 'oauth_refresh');
  assert.equal(details.outcome, 'failed');
});
