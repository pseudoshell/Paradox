import type { ProductId } from '../cloud/ids.ts';
import type { VerifiedIdentity } from './identity.ts';


export const FORBIDDEN_CODE = 'FORBIDDEN' as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type MembershipRole = 'admin' | 'member' | 'owner';

export interface ActorContext extends VerifiedIdentity {
  actorId: ProductId;
  membershipRole: MembershipRole;
  workspaceId: ProductId;
}

export interface BootstrapRecord {
  actor_id: string;
  membership_role: string;
  membership_status: string;
  workspace_id: string;
}

export class ForbiddenError extends Error {
  readonly code = FORBIDDEN_CODE;
  readonly retryable = false;
  readonly status = 403;

  constructor() {
    super('Access to an active workspace is required.');
    this.name = 'ForbiddenError';
  }
}

function isProductId(value: unknown): value is ProductId {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isMembershipRole(value: unknown): value is MembershipRole {
  return value === 'owner' || value === 'admin' || value === 'member';
}

/**
 * Converts the database bootstrap result into trusted request context.
 * Inactive memberships fail closed and are never repaired implicitly.
 */
export function requireActiveActorContext(
  identity: VerifiedIdentity,
  record: BootstrapRecord | null,
): ActorContext {
  if (
    !record ||
    !isProductId(record.actor_id) ||
    !isProductId(record.workspace_id) ||
    !isMembershipRole(record.membership_role) ||
    record.membership_status !== 'active'
  ) {
    throw new ForbiddenError();
  }

  return {
    ...identity,
    actorId: record.actor_id,
    membershipRole: record.membership_role,
    workspaceId: record.workspace_id,
  };
}
