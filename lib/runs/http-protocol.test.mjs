import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mapRunErrorToErrorCode,
  mapRunErrorToStatusCode,
  requireSameOriginHeaders,
} from './http-protocol.ts';

test('requireSameOriginHeaders validates matching host and origin headers', () => {
  assert.doesNotThrow(() =>
    requireSameOriginHeaders(
      'https://paradox.ai/api/runs',
      'paradox.ai',
      'https://paradox.ai',
    ),
  );

  assert.throws(
    () =>
      requireSameOriginHeaders(
        'https://paradox.ai/api/runs',
        'paradox.ai',
        'https://evil.com',
      ),
    (error) => error.code === 'RUN_FORBIDDEN' && error.status === 403,
  );
  assert.throws(
    () => requireSameOriginHeaders(
      'https://paradox.ai/api/runs',
      'paradox.ai',
      null,
    ),
    (error) => error.code === 'RUN_FORBIDDEN' && error.status === 403,
  );
});

test('mapRunErrorToStatusCode and mapRunErrorToErrorCode map error instances accurately', () => {
  const notFoundErr = { code: 'RUN_NOT_FOUND', message: 'Run not found' };
  assert.equal(mapRunErrorToStatusCode(notFoundErr), 404);
  assert.equal(mapRunErrorToErrorCode(notFoundErr), 'RUN_NOT_FOUND');

  const conflictErr = { code: 'RUN_CONFLICT', message: 'Conflict' };
  assert.equal(mapRunErrorToStatusCode(conflictErr), 409);
  assert.equal(mapRunErrorToErrorCode(conflictErr), 'RUN_CONFLICT');

  const validationErr = { code: 'INVALID_RUN_REQUEST', status: 400 };
  assert.equal(mapRunErrorToStatusCode(validationErr), 400);
  assert.equal(mapRunErrorToErrorCode(validationErr), 'INVALID_RUN_REQUEST');

  const originErr = { code: 'RUN_FORBIDDEN', status: 403 };
  assert.equal(mapRunErrorToStatusCode(originErr), 403);
  assert.equal(mapRunErrorToErrorCode(originErr), 'RUN_FORBIDDEN');

  const unknownErr = new Error('Random error');
  assert.equal(mapRunErrorToStatusCode(unknownErr), 500);
  assert.equal(mapRunErrorToErrorCode(unknownErr), 'INTERNAL_SERVER_ERROR');
});
