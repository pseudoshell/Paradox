import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodeOAuthState,
  encodeOAuthState,
  OAuthStateError,
} from './oauth-state.ts';

const actorId = '01900000-0000-7000-8000-000000004001';
const workspaceId = '01900000-0000-7000-8000-000000004002';
const secret = 'test-signing-secret-key-12345';

test('encodeOAuthState and decodeOAuthState round-trips state securely', () => {
  const token = encodeOAuthState(
    {
      actorId,
      catalogId: 'github',
      codeVerifier: 'test-code-verifier-string-123',
      workspaceId,
    },
    secret,
  );

  const payload = decodeOAuthState(token, secret);
  assert.equal(payload.actorId, actorId);
  assert.equal(payload.workspaceId, workspaceId);
  assert.equal(payload.catalogId, 'github');
  assert.equal(payload.codeVerifier, 'test-code-verifier-string-123');
});

test('decodeOAuthState rejects tampered state tokens', () => {
  const token = encodeOAuthState(
    {
      actorId,
      catalogId: 'github',
      codeVerifier: 'verifier',
      workspaceId,
    },
    secret,
  );

  const parts = token.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      actorId,
      catalogId: 'malicious_catalog',
      codeVerifier: 'verifier',
      expiresAt: Date.now() + 60000,
      nonce: '1234567890',
      workspaceId,
    }),
  ).toString('base64url');

  const tamperedToken = `${tamperedPayload}.${parts[1]}`;

  assert.throws(
    () => decodeOAuthState(tamperedToken, secret),
    (err) => err instanceof OAuthStateError && err.code === 'STATE_SIGNATURE_MISMATCH',
  );
});

test('decodeOAuthState rejects expired tokens', () => {
  const expiredToken = encodeOAuthState(
    {
      actorId,
      catalogId: 'github',
      codeVerifier: 'verifier',
      ttlMs: -1000,
      workspaceId,
    },
    secret,
  );

  assert.throws(
    () => decodeOAuthState(expiredToken, secret),
    (err) => err instanceof OAuthStateError && err.code === 'STATE_EXPIRED',
  );
});

test('encodeOAuthState and decodeOAuthState fail closed when signing secret is missing', () => {
  const originalSecret = process.env.PARADOX_OAUTH_SIGNING_SECRET;
  const originalAuthSecret = process.env.AUTH_SECRET;
  try {
    delete process.env.PARADOX_OAUTH_SIGNING_SECRET;
    delete process.env.AUTH_SECRET;

    assert.throws(
      () =>
        encodeOAuthState({
          actorId,
          catalogId: 'github',
          codeVerifier: 'verifier',
          workspaceId,
        }),
      (err) =>
        err instanceof OAuthStateError &&
        err.code === 'MISSING_SIGNING_SECRET' &&
        err.message.includes('not configured'),
    );

    assert.throws(
      () => decodeOAuthState('some.fake.token'),
      (err) =>
        err instanceof OAuthStateError &&
        err.code === 'MISSING_SIGNING_SECRET' &&
        err.message.includes('not configured'),
    );
  } finally {
    if (originalSecret) process.env.PARADOX_OAUTH_SIGNING_SECRET = originalSecret;
    if (originalAuthSecret) process.env.AUTH_SECRET = originalAuthSecret;
  }
});

test('decodeOAuthState rejects altered and mismatched length signatures timing-safely', () => {
  const token = encodeOAuthState(
    {
      actorId,
      catalogId: 'github',
      codeVerifier: 'verifier',
      workspaceId,
    },
    secret,
  );

  const [dataB64, signature] = token.split('.');

  // Truncated signature
  const shortToken = `${dataB64}.${signature.slice(0, 10)}`;
  assert.throws(
    () => decodeOAuthState(shortToken, secret),
    (err) => err instanceof OAuthStateError && err.code === 'STATE_SIGNATURE_MISMATCH',
  );

  // Altered single character (same length)
  const modifiedSig = signature.slice(0, -1) + (signature.endsWith('a') ? 'b' : 'a');
  const alteredToken = `${dataB64}.${modifiedSig}`;
  assert.throws(
    () => decodeOAuthState(alteredToken, secret),
    (err) => err instanceof OAuthStateError && err.code === 'STATE_SIGNATURE_MISMATCH',
  );
});
