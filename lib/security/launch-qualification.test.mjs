import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAuditMetadata } from './audit-log-sanitizer.ts';
import { validateSameOrigin } from './same-origin.ts';
import { buildRateLimitHeaders } from './rate-limit-headers.ts';
import { parseRateLimitWindowMs } from './types.ts';
import { validateProxyResponseHeaders } from './proxy-guard-validator.ts';

test('W14 Launch Qualification: Security & Boundary Verification Suite', async (t) => {
  await t.test('1. Multi-tenant security audit sanitizer strips all credentials and secret tokens', () => {
    const rawMetadata = {
      apiKey: 'sk-ant-api03-1234567890abcdef',
      authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xyz',
      clientIp: '198.51.100.42',
      nested: {
        geminiKey: 'AIzaSyD-123456789',
        password: 'SuperSecretPassword123!',
      },
      normalField: 'safe-public-value',
      refreshToken: 'rt_998877665544332211',
    };

    const sanitized = sanitizeAuditMetadata(rawMetadata);
    assert.strictEqual(sanitized.apiKey, '[REDACTED]');
    assert.strictEqual(sanitized.authorization, '[REDACTED]');
    assert.strictEqual(sanitized.normalField, 'safe-public-value');
    assert.strictEqual(sanitized.clientIp, '198.51.100.42');
    assert.strictEqual(sanitized.nested.geminiKey, '[REDACTED]');
    assert.strictEqual(sanitized.nested.password, '[REDACTED]');
    assert.strictEqual(sanitized.refreshToken, '[REDACTED]');
  });

  await t.test('2. CSRF/Same-Origin Guard strictly protects state-modifying endpoints', () => {
    const validPost = {
      headers: {
        get: (k) => {
          const map = { host: 'paradox.app', origin: 'https://paradox.app' };
          return map[k.toLowerCase()] || null;
        },
      },
      method: 'POST',
    };
    assert.strictEqual(validateSameOrigin(validPost), true);

    const spoofedPost = {
      headers: {
        get: (k) => {
          const map = { host: 'paradox.app', origin: 'https://attacker.evil.com' };
          return map[k.toLowerCase()] || null;
        },
      },
      method: 'POST',
    };
    assert.strictEqual(validateSameOrigin(spoofedPost), false);
  });

  await t.test('3. Rate limiting headers accurately reflect consumption and time windows', () => {
    const headers = buildRateLimitHeaders({
      allowed: true,
      currentHits: 15,
      maxHits: 100,
      resetAtMs: 1724000000000,
    });

    assert.strictEqual(headers['X-RateLimit-Limit'], '100');
    assert.strictEqual(headers['X-RateLimit-Remaining'], '85');
    assert.strictEqual(headers['X-RateLimit-Reset'], '1724000000');
    assert.strictEqual(parseRateLimitWindowMs('1m'), 60000);
    assert.strictEqual(parseRateLimitWindowMs('1h'), 3600000);
  });

  await t.test('4. Image Proxy validator prevents SSRF and malicious payload exfiltration', () => {
    const result = validateProxyResponseHeaders('image/png; charset=utf-8', '2048');
    assert.strictEqual(result.contentType, 'image/png');
    assert.strictEqual(result.contentLength, 2048);

    assert.throws(
      () => validateProxyResponseHeaders('text/html', '1024'),
      (err) => err.code === 'UNSUPPORTED_CONTENT_TYPE',
    );

    assert.throws(
      () => validateProxyResponseHeaders('image/jpeg', '10485760', { maxResponseSizeBytes: 5242880 }),
      (err) => err.code === 'RESPONSE_TOO_LARGE',
    );
  });
});
