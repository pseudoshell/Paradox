import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FORBIDDEN_CODE,
  ForbiddenError,
  requireActiveActorContext,
} from './context.ts';

const identity = {
  assuranceLevel: 'aal1',
  authUserId: '10000000-0000-4000-8000-000000000001',
  sessionId: '20000000-0000-4000-8000-000000000001',
};

const activeMembership = {
  actor_id: '0198a72c-0000-7000-8000-000000000001',
  membership_role: 'owner',
  membership_status: 'active',
  workspace_id: '0198a72c-0000-7000-8000-000000000002',
};

test('combines verified identity with an active product membership', () => {
  assert.deepEqual(requireActiveActorContext(identity, activeMembership), {
    ...identity,
    actorId: activeMembership.actor_id,
    membershipRole: 'owner',
    workspaceId: activeMembership.workspace_id,
  });
});

test('fails closed for missing, inactive, or malformed membership results', () => {
  const invalidRecords = [
    null,
    { ...activeMembership, membership_status: 'revoked' },
    { ...activeMembership, membership_role: 'superuser' },
    { ...activeMembership, actor_id: 'not-a-uuid' },
  ];

  for (const record of invalidRecords) {
    assert.throws(
      () => requireActiveActorContext(identity, record),
      (error) =>
        error instanceof ForbiddenError &&
        error.code === FORBIDDEN_CODE &&
        error.status === 403 &&
        error.retryable === false,
    );
  }
});
