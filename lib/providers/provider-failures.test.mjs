import assert from 'node:assert/strict';
import test from 'node:test';
import { GENERIC_PROVIDER_FAILURE, describeProviderFailure } from './provider-failures.ts';

test('a file-balance refusal says what to do about it', () => {
  const message = describeProviderFailure('This request requires at least $0.50 in balance for files');
  assert.match(message, /\$0\.50/);
  assert.match(message, /PDFs|file attachments/i);
});

test('money, plan, rate limit and permission each read differently', () => {
  const messages = [
    describeProviderFailure('402 Payment Required'),
    describeProviderFailure('This model is not available in your subscription tier'),
    describeProviderFailure('Rate limit exceeded, please retry'),
    describeProviderFailure('You have no permission to access this resource'),
  ];
  assert.equal(new Set(messages).size, messages.length, 'each cause gets its own sentence');
});

test('an unrecognised vendor error stays generic instead of leaking internals', () => {
  assert.equal(describeProviderFailure('socket hang up'), GENERIC_PROVIDER_FAILURE);
  assert.equal(describeProviderFailure(''), GENERIC_PROVIDER_FAILURE);
  assert.equal(describeProviderFailure(null), GENERIC_PROVIDER_FAILURE);
});

test('the vendor status code alone is enough to name the cause', () => {
  assert.match(describeProviderFailure('429 Too Many Requests'), /rate limiting/i);
  assert.match(describeProviderFailure('403 Forbidden'), /not allowed/i);
});
