export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { cloudConnectorService } from '@/lib/connectors/service.server';
import { auditConnectorEgressDenied } from '@/lib/connectors/audit.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

interface RouteContext {
  params: Promise<{ installationId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.health',
      maxHits: 10,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const { installationId } = await context.params;
    const health = await cloudConnectorService.checkHealth(installationId);
    await logRequestSecurityEvent(request, security.context, {
      details: {
        healthy: health.healthy,
        outcome: 'success',
        status: health.installation.status,
      },
      eventType: 'connector.health_checked',
      targetResource: `connector:${health.installation.id}`,
    });
    return connectorResponse(health);
  } catch (error) {
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'health_check');
    return connectorErrorResponse(error);
  }
}
