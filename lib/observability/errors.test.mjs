import assert from 'node:assert/strict';
import test from 'node:test';

import { ForbiddenError } from '../auth/context.ts';
import { UnauthenticatedError } from '../auth/identity.ts';
import { EgressPolicyError } from '../connectors/egress-policy.ts';
import { RateLimitUnavailableError } from '../security/types.ts';

import { TriggerConfigurationError } from '../trigger/config.ts';
import { classifyOperationalError } from './error-classifier.ts';

test('classifyOperationalError classifies UnauthenticatedError as 401', () => {
  const err = new UnauthenticatedError();
  const classified = classifyOperationalError(err, { requestId: 'req-auth-1' });

  assert.equal(classified.statusCode, 401);
  assert.equal(classified.category, 'AUTHENTICATION_ERROR');
  assert.equal(classified.isClientError, true);
  assert.equal(classified.requestId, 'req-auth-1');
  assert.equal(classified.retryable, false);
});

test('classifyOperationalError classifies ForbiddenError as 403', () => {
  const err = new ForbiddenError();
  const classified = classifyOperationalError(err, { requestId: 'req-auth-2' });

  assert.equal(classified.statusCode, 403);
  assert.equal(classified.category, 'AUTHORIZATION_ERROR');
  assert.equal(classified.isClientError, true);
  assert.equal(classified.requestId, 'req-auth-2');
  assert.equal(classified.retryable, false);
});

test('classifyOperationalError classifies EgressPolicyError as 403 EGRESS_BLOCKED', () => {
  const err = new EgressPolicyError('FORBIDDEN_EGRESS_TARGET', 'Private IP blocked');
  const classified = classifyOperationalError(err);

  assert.equal(classified.statusCode, 403);
  assert.equal(classified.category, 'EGRESS_BLOCKED');
  assert.equal(classified.code, 'FORBIDDEN_EGRESS_TARGET');
  assert.equal(classified.isClientError, true);
});

test('classifyOperationalError classifies RateLimitUnavailableError as 503 retryable', () => {
  const err = new RateLimitUnavailableError();
  const classified = classifyOperationalError(err);

  assert.equal(classified.statusCode, 503);
  assert.equal(classified.category, 'RATE_LIMIT_ERROR');
  assert.equal(classified.retryable, true);
  assert.equal(classified.isClientError, false);
});

test('classifyOperationalError classifies TriggerConfigurationError as 503 retryable', () => {
  const err = new TriggerConfigurationError();
  const classified = classifyOperationalError(err);

  assert.equal(classified.statusCode, 503);
  assert.equal(classified.category, 'TRIGGER_ERROR');
  assert.equal(classified.retryable, true);
  assert.equal(classified.isClientError, false);
});

test('classifyOperationalError sanitizes extra metadata keys', () => {
  const err = new Error('Something failed');
  const classified = classifyOperationalError(err, {
    extra: {
      apiKey: 'secret-12345',
      safeParam: 'allowed-data',
    },
    requestId: 'req-abc',
  });

  assert.equal(classified.statusCode, 500);
  assert.equal(classified.category, 'INTERNAL_SERVER_ERROR');
  assert.equal(classified.metadata.apiKey, '[REDACTED]');
  assert.equal(classified.metadata.safeParam, 'allowed-data');
});
