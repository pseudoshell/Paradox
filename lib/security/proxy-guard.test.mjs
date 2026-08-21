import assert from 'node:assert/strict';
import test from 'node:test';

import { validateProxyResponseHeaders } from './proxy-guard-validator.ts';

test('validateProxyResponseHeaders accepts valid image content-types within size limits', () => {
  const result = validateProxyResponseHeaders('image/png; charset=utf-8', '2048');
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.contentLength, 2048);
});

test('validateProxyResponseHeaders rejects unsupported content types like HTML', () => {
  assert.throws(
    () => validateProxyResponseHeaders('text/html', '1024'),
    (err) => err.code === 'UNSUPPORTED_CONTENT_TYPE',
  );
});

test('validateProxyResponseHeaders rejects responses exceeding maximum size limit', () => {
  assert.throws(
    () => validateProxyResponseHeaders('image/jpeg', '10485760', { maxResponseSizeBytes: 5242880 }),
    (err) => err.code === 'RESPONSE_TOO_LARGE',
  );
});
