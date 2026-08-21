import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveRequestId,
  sanitizeRequestId,
  withRequestIdHeader,
} from './request-id.ts';

test('sanitizeRequestId accepts valid UUIDs and alphanumeric identifiers', () => {
  const validUuid = '018f8e00-0000-7000-8000-000000000001';
  assert.equal(sanitizeRequestId(validUuid), validUuid);

  const customId = 'req_prod_12345:cluster.a';
  assert.equal(sanitizeRequestId(customId), customId);
});

test('sanitizeRequestId rejects overlong, empty, or malicious strings with CRLF', () => {
  assert.equal(sanitizeRequestId(''), null);
  assert.equal(sanitizeRequestId(null), null);
  assert.equal(sanitizeRequestId(undefined), null);

  // Over 64 chars
  const overlong = 'a'.repeat(65);
  assert.equal(sanitizeRequestId(overlong), null);

  // CRLF injection attempt
  assert.equal(sanitizeRequestId('req-123\r\nInjected-Header: evil'), null);
  assert.equal(sanitizeRequestId('req 123 with spaces'), null);
  assert.equal(sanitizeRequestId('<script>'), null);
});

test('resolveRequestId extracts existing valid header from Request or Headers', () => {
  const customId = '018f8e00-0000-7000-8000-000000000042';
  const req = new Request('http://localhost/api/test', {
    headers: { 'x-request-id': customId },
  });

  assert.equal(resolveRequestId(req), customId);

  const headers = new Headers({ 'x-request-id': customId });
  assert.equal(resolveRequestId(headers), customId);
});

test('resolveRequestId generates a new UUID when header is missing or invalid', () => {
  const req = new Request('http://localhost/api/test');
  const resolved = resolveRequestId(req);
  assert.ok(typeof resolved === 'string' && resolved.length >= 32);

  const invalidReq = new Request('http://localhost/api/test', {
    headers: { 'x-request-id': 'bad injection \n' },
  });
  const fallback = resolveRequestId(invalidReq);
  assert.notEqual(fallback, 'bad injection \n');
  assert.ok(typeof fallback === 'string' && fallback.length >= 32);
});

test('withRequestIdHeader sets x-request-id on Headers instance', () => {
  const initial = { 'Content-Type': 'application/json' };
  const headers = withRequestIdHeader(initial, 'req-999');

  assert.equal(headers.get('Content-Type'), 'application/json');
  assert.equal(headers.get('x-request-id'), 'req-999');
});
