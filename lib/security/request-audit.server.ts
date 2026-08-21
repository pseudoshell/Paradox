import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import { requireServerActorContext } from '@/lib/auth/server';
import { logSecurityAuditEvent } from './audit-log';
import type { SecurityAuditEventType } from './types';

type AuditActorContext = Pick<ActorContext, 'actorId' | 'workspaceId'>;

export interface RequestAuditEvent {
  details?: Record<string, unknown>;
  eventType: SecurityAuditEventType;
  targetResource?: string | null;
}

/**
 * Writes a bounded, secret-free audit event using the already verified actor.
 * Audit persistence is deliberately best-effort; a logging outage must not
 * turn a successful user mutation into a duplicate or partial retry.
 */
export function logRequestSecurityEvent(
  request: Request,
  context: AuditActorContext,
  event: RequestAuditEvent,
): Promise<boolean> {
  return logSecurityAuditEvent({
    actorId: context.actorId,
    details: event.details,
    eventType: event.eventType,
    ipAddress: readTrustedClientIp(request),
    targetResource: limitText(event.targetResource, 500),
    userAgent: limitText(request.headers.get('user-agent'), 512),
    workspaceId: context.workspaceId,
  });
}

/**
 * Records an origin/security denial when a verified workspace is available.
 * Unauthenticated denials cannot satisfy the audit table's required workspace
 * key and are therefore intentionally not persisted.
 */
export async function logRequestSecurityDenial(
  request: Request,
  event: RequestAuditEvent,
): Promise<void> {
  try {
    const context = await requireServerActorContext();
    await logRequestSecurityEvent(request, context, event);
  } catch {
    // Denials must remain fail-closed even if identity or audit persistence is unavailable.
  }
}

export function readTrustedClientIp(request: Request): string {
  const candidate = request.headers.get('x-vercel-forwarded-for')
    ?? request.headers.get('x-real-ip')
    ?? 'unknown';
  const first = candidate.split(',')[0]?.trim() ?? 'unknown';
  return /^[0-9a-f:.]{1,64}$/i.test(first) ? first : 'unknown';
}

function limitText(value: string | null | undefined, maxLength: number): string | null {
  if (!value) return null;
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}
