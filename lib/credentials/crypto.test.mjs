import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import {
  CredentialCryptoError,
  CredentialKeyring,
  createCredentialHint,
  decryptCredential,
  encryptCredential,
} from './crypto.ts';

const binding = {
  credentialId: '01900000-0000-7000-8000-000000000001',
  purpose: 'model-provider-key',
  workspaceId: '01900000-0000-7000-8000-000000000002',
};

function encodedKey() {
  return randomBytes(32).toString('base64url');
}

function keyring(activeVersion = 'v1', keys = { v1: encodedKey() }) {
  return CredentialKeyring.fromEnvironment({
    PARADOX_CREDENTIAL_ACTIVE_KEY_VERSION: activeVersion,
    PARADOX_CREDENTIAL_WRAPPING_KEYS: JSON.stringify(keys),
  });
}

test('round-trips a purpose- and tenant-bound credential', () => {
  const ring = keyring();
  const envelope = encryptCredential('provider-secret-value', binding, ring);

  assert.equal(envelope.algorithm, 'A256GCM');
  assert.equal(envelope.keyVersion, 'v1');
  assert.equal(envelope.version, 1);
  assert.equal(
    decryptCredential(envelope, binding, ring),
    'provider-secret-value',
  );
  assert.equal(JSON.stringify(envelope).includes('provider-secret-value'), false);
});

test('supports a tenant-bound transient OAuth PKCE envelope', () => {
  const ring = keyring();
  const transactionBinding = {
    credentialId: '01900000-0000-7000-8000-000000000005',
    purpose: 'oauth-pkce-verifier',
    workspaceId: binding.workspaceId,
  };
  const envelope = encryptCredential('oauth-code-verifier', transactionBinding, ring);

  assert.equal(
    decryptCredential(envelope, transactionBinding, ring),
    'oauth-code-verifier',
  );
  assert.equal(JSON.stringify(envelope).includes('oauth-code-verifier'), false);
});

test('fails closed for a different tenant, resource, or purpose', () => {
  const ring = keyring();
  const envelope = encryptCredential('provider-secret-value', binding, ring);
  const mismatches = [
    {
      ...binding,
      workspaceId: '01900000-0000-7000-8000-000000000003',
    },
    {
      ...binding,
      credentialId: '01900000-0000-7000-8000-000000000004',
    },
    { ...binding, purpose: 'search-provider-key' },
  ];

  for (const mismatch of mismatches) {
    assert.throws(
      () => decryptCredential(envelope, mismatch, ring),
      CredentialCryptoError,
    );
  }
});

test('rejects tampering without exposing plaintext in errors', () => {
  const ring = keyring();
  const secret = 'never-log-this-secret';
  const envelope = encryptCredential(secret, binding, ring);
  const tampered = {
    ...envelope,
    ciphertext: `${envelope.ciphertext[0] === 'A' ? 'B' : 'A'}${envelope.ciphertext.slice(1)}`,
  };

  assert.throws(
    () => decryptCredential(tampered, binding, ring),
    (error) =>
      error instanceof CredentialCryptoError &&
      !error.message.includes(secret),
  );
});

test('decrypts an old key version after rotation', () => {
  const v1 = encodedKey();
  const v2 = encodedKey();
  const original = keyring('v1', { v1 });
  const envelope = encryptCredential('rotatable-secret', binding, original);
  const rotated = keyring('v2', { v1, v2 });

  assert.equal(
    decryptCredential(envelope, binding, rotated),
    'rotatable-secret',
  );
  assert.equal(
    encryptCredential('new-secret', binding, rotated).keyVersion,
    'v2',
  );
});

test('rejects missing, malformed, and unavailable wrapping keys', () => {
  assert.throws(
    () => CredentialKeyring.fromEnvironment({}),
    CredentialCryptoError,
  );
  assert.throws(
    () =>
      keyring('v1', {
        v1: Buffer.alloc(31).toString('base64url'),
      }),
    CredentialCryptoError,
  );

  const original = keyring();
  const envelope = encryptCredential('provider-secret-value', binding, original);
  assert.throws(
    () => decryptCredential(envelope, binding, keyring('v2', { v2: encodedKey() })),
    CredentialCryptoError,
  );
});

test('produces only a last-four display hint', () => {
  assert.equal(createCredentialHint('  provider-secret-1234  '), '••••1234');
  assert.equal(createCredentialHint('abc'), null);
});
