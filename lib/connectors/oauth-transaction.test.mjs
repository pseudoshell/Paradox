import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OAuthTransactionError,
  createOpaqueOAuthState,
  hashOAuthState,
  parseOAuthRedirectUri,
} from './oauth-transaction.ts';

test('creates an opaque high-entropy state and hashes it for persistence', () => {
  const first = createOpaqueOAuthState();
  const second = createOpaqueOAuthState();

  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.match(hashOAuthState(first), /^[0-9a-f]{64}$/);
});

test('accepts only the exact production connector callback', () => {
  assert.equal(
    parseOAuthRedirectUri('https://paradox.example/auth/connectors/callback'),
    'https://paradox.example/auth/connectors/callback',
  );
  for (const value of [
    'https://paradox.example/auth/connectors/callback?next=https://evil.example',
    'https://paradox.example/other-callback',
    'http://paradox.example/auth/connectors/callback',
    'https://user:secret@paradox.example/auth/connectors/callback',
  ]) {
    assert.throws(() => parseOAuthRedirectUri(value), OAuthTransactionError);
  }
});

test('permits the exact loopback callback only when explicitly enabled', () => {
  const callback = 'http://localhost:3000/auth/connectors/callback';
  assert.throws(() => parseOAuthRedirectUri(callback), OAuthTransactionError);
  assert.equal(parseOAuthRedirectUri(callback, true), callback);
  assert.throws(
    () => parseOAuthRedirectUri('http://192.168.1.2/auth/connectors/callback', true),
    OAuthTransactionError,
  );
});

test('rejects malformed and attacker-selected OAuth state', () => {
  for (const value of ['', 'short', 'a'.repeat(44), null]) {
    assert.throws(() => hashOAuthState(value), OAuthTransactionError);
  }
});
