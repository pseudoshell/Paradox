import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import type { ProductId } from '@/lib/cloud/ids';
import { logSecurityAuditEvent } from '@/lib/security/audit-log';
import { isEgressPolicyError, type EgressPolicyError } from './egress-policy';

export { isEgressPolicyError };

/**
 * Records only the bounded egress policy code; endpoint URLs and provider
 * response bodies are intentionally excluded from the audit stream.
 */
export async function auditConnectorEgressDenied(
  request: Request,
  context: Pick<ActorContext, 'actorId' | 'workspaceId'> | null,
  error: unknown,
  operation: string,
): Promise<void> {
  if (!context || !isEgressPolicyError(error)) return;
  await logRequestSecurityEvent(request, context, {
    details: {
      code: error.code,
      operation,
      outcome: 'denied',
    },
    eventType: 'egress.blocked_ssrf',
  });
}

/**
 * Records an OAuth token refresh failure without capturing provider response bodies,
 * tokens, or sensitive client parameters.
 */
export async function auditOAuthRefreshFailed(
  context: Pick<ActorContext, 'actorId' | 'workspaceId'>,
  installationId: ProductId,
  error: unknown,
  failureCode: string,
): Promise<void> {
  if (isEgressPolicyError(error)) {
    await logSecurityAuditEvent({
      actorId: context.actorId,
      details: {
        code: error.code,
        operation: 'oauth_refresh',
        outcome: 'denied',
      },
      eventType: 'egress.blocked_ssrf',
      targetResource: `connector:${installationId}`,
      workspaceId: context.workspaceId,
    }).catch(() => undefined);
    return;
  }

  await logSecurityAuditEvent({
    actorId: context.actorId,
    details: {
      code: failureCode,
      operation: 'oauth_refresh',
      outcome: 'failed',
    },
    eventType: 'connector.oauth_failed',
    targetResource: `connector:${installationId}`,
    workspaceId: context.workspaceId,
  }).catch(() => undefined);
}
