import assert from 'node:assert/strict';
import test from 'node:test';

import {
  requireVerifiedIdentity,
  UNAUTHENTICATED_CODE,
  UnauthenticatedError,
} from './identity.ts';

const validClaims = {
  aal: 'aal1',
  is_anonymous: false,
  role: 'authenticated',
  session_id: '20000000-0000-4000-8000-000000000001',
  sub: '10000000-0000-4000-8000-000000000001',
  user_metadata: { role: 'owner' },
};

function sourceWith(data, error = null) {
  return {
    async getClaims() {
      return { data, error };
    },
  };
}

test('returns only trusted identity fields from verified claims', async () => {
  const identity = await requireVerifiedIdentity(
    sourceWith({ claims: validClaims }),
  );

  assert.deepEqual(identity, {
    assuranceLevel: 'aal1',
    authUserId: '10000000-0000-4000-8000-000000000001',
    sessionId: '20000000-0000-4000-8000-000000000001',
  });
  assert.equal('user_metadata' in identity, false);
});

test('rejects missing, malformed, anonymous, and non-user claims', async () => {
  const invalidClaims = [
    null,
    {},
    { ...validClaims, sub: 'not-a-uuid' },
    { ...validClaims, session_id: 'not-a-uuid' },
    { ...validClaims, is_anonymous: true },
    { ...validClaims, role: 'service_role' },
  ];

  for (const claims of invalidClaims) {
    await assert.rejects(
      requireVerifiedIdentity(sourceWith(claims ? { claims } : null)),
      UnauthenticatedError,
    );
  }
});

test('sanitizes provider errors into the stable authentication contract', async () => {
  const failingSources = [
    sourceWith(null, new Error('raw provider detail')),
    {
      async getClaims() {
        throw new Error('network detail');
      },
    },
  ];

  for (const source of failingSources) {
    await assert.rejects(
      requireVerifiedIdentity(source),
      (error) =>
        error instanceof UnauthenticatedError &&
        error.code === UNAUTHENTICATED_CODE &&
        error.message === 'Authentication is required.' &&
        error.retryable === false &&
        error.status === 401,
    );
  }
});
