import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatErrorForLog,
  formatStructuredLog,
  getMinimumLogLevel,
  isLevelEnabled,
} from './logger-format.ts';

test('getMinimumLogLevel resolves environment levels or defaults to info', () => {
  assert.equal(getMinimumLogLevel('DEBUG'), 'debug');
  assert.equal(getMinimumLogLevel('warn'), 'warn');
  assert.equal(getMinimumLogLevel('ERROR'), 'error');
  assert.equal(getMinimumLogLevel('unknown'), 'info');
  assert.equal(getMinimumLogLevel(undefined), 'info');
});

test('isLevelEnabled correctly gates lower severity levels', () => {
  assert.equal(isLevelEnabled('debug', 'info'), false);
  assert.equal(isLevelEnabled('info', 'info'), true);
  assert.equal(isLevelEnabled('warn', 'info'), true);
  assert.equal(isLevelEnabled('error', 'info'), true);

  assert.equal(isLevelEnabled('info', 'warn'), false);
  assert.equal(isLevelEnabled('warn', 'warn'), true);
  assert.equal(isLevelEnabled('error', 'warn'), true);
});

test('formatErrorForLog safely serializes Error objects without secrets', () => {
  const err = new Error('Database connection timed out');
  err.name = 'TimeoutError';
  const serialized = formatErrorForLog(err);

  assert.equal(serialized.name, 'TimeoutError');
  assert.equal(serialized.message, 'Database connection timed out');

  const stringErr = formatErrorForLog('raw string error');
  assert.equal(stringErr.name, 'UnknownError');
  assert.equal(stringErr.message, 'raw string error');
});

test('formatStructuredLog sanitizes secrets and redacts sensitive metadata keys', () => {
  const log = formatStructuredLog(
    'info',
    'User authorized connector',
    {
      actorId: '018f8e00-0000-7000-8000-000000000001',
      apiKey: 'sk-secret-key-12345',
      nested: {
        accessToken: 'oauth-token-val',
        publicField: 'safe-data',
      },
      requestId: 'req-abc-123',
      workspaceId: '018f8e00-0000-7000-8000-000000000002',
    },
    undefined,
    45.678,
  );

  assert.equal(log.level, 'info');
  assert.equal(log.service, 'paradox-web');
  assert.equal(log.message, 'User authorized connector');
  assert.equal(log.requestId, 'req-abc-123');
  assert.equal(log.actorId, '018f8e00-0000-7000-8000-000000000001');
  assert.equal(log.workspaceId, '018f8e00-0000-7000-8000-000000000002');
  assert.equal(log.durationMs, 45.68);

  // Metadata redaction verification
  assert.equal(log.metadata.apiKey, '[REDACTED]');
  assert.equal(log.metadata.nested.accessToken, '[REDACTED]');
  assert.equal(log.metadata.nested.publicField, 'safe-data');
});
