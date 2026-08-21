import assert from 'node:assert/strict';
import test from 'node:test';

import { sanitizeAuditMetadata } from './audit-log-sanitizer.ts';

test('sanitizeAuditMetadata redacts sensitive API keys and tokens from metadata object', () => {
  const rawMetadata = {
    action: 'credential.created',
    apiKey: 'sk-proj-secret12345',
    nested: {
      auth_token: 'bearer-abc',
      provider: 'google',
    },
    userEmail: 'user@example.com',
  };

  const sanitized = sanitizeAuditMetadata(rawMetadata);
  assert.equal(sanitized.action, 'credential.created');
  assert.equal(sanitized.apiKey, '[REDACTED]');
  assert.equal(sanitized.userEmail, 'user@example.com');
  assert.equal((sanitized.nested).auth_token, '[REDACTED]');
  assert.equal((sanitized.nested).provider, 'google');
});
