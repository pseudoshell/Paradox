import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHARE_TOKEN_MAX_LENGTH,
  SHARE_TOKEN_MIN_LENGTH,
  createShareToken,
  encodeBase64Url,
  isShareToken,
} from './tokens.ts';

test('mints a URL-safe token with enough entropy to be unguessable', () => {
  const token = createShareToken();
  assert.equal(token.length, 43);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.ok(isShareToken(token));
});

test('never repeats a token', () => {
  const tokens = new Set(Array.from({ length: 500 }, () => createShareToken()));
  assert.equal(tokens.size, 500);
});

test('encodes base64url without padding for every byte length', () => {
  assert.equal(encodeBase64Url(new Uint8Array([])), '');
  assert.equal(encodeBase64Url(new Uint8Array([0])), 'AA');
  assert.equal(encodeBase64Url(new Uint8Array([0, 0])), 'AAA');
  assert.equal(encodeBase64Url(new Uint8Array([255, 255, 255])), '____');
});

test('rejects tokens that are too short, too long, or not URL-safe', () => {
  assert.equal(isShareToken('a'.repeat(SHARE_TOKEN_MIN_LENGTH - 1)), false);
  assert.equal(isShareToken('a'.repeat(SHARE_TOKEN_MAX_LENGTH + 1)), false);
  assert.equal(isShareToken('a'.repeat(SHARE_TOKEN_MIN_LENGTH) + '+'), false);
  assert.equal(isShareToken('a'.repeat(SHARE_TOKEN_MIN_LENGTH)), true);
});
