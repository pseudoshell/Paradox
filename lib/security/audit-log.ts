import { createSupabaseAdminClient } from '../supabase/admin.ts';
import { sanitizeAuditMetadata } from './audit-log-sanitizer.ts';
import type { SecurityAuditEvent } from './types.ts';

export { sanitizeAuditMetadata };

/**
 * Records a security audit log entry into the `security_audit_logs` table.
 */
export async function logSecurityAuditEvent(event: SecurityAuditEvent): Promise<boolean> {
  try {
    const adminClient = createSupabaseAdminClient();
    if (!adminClient) {
      console.warn('[SecurityAudit] Admin client unavailable, skipping audit log write.');
      return false;
    }

    const sanitizedMetadata = event.details ? sanitizeAuditMetadata(event.details) : {};

    const { error } = await adminClient.from('security_audit_logs').insert({
      actor_id: event.actorId || null,
      event_type: event.eventType,
      ip_address: event.ipAddress || null,
      metadata: sanitizedMetadata,
      target_resource: event.targetResource || null,
      user_agent: event.userAgent || null,
      workspace_id: event.workspaceId,
    });

    if (error) {
      console.error('[SecurityAudit] Database insert error:', error.message);
      return false;
    }

    return true;
  } catch (err) {
    console.error('[SecurityAudit] Unexpected exception:', err);
    return false;
  }
}
