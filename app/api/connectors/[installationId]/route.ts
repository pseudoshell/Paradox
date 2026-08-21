export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { cloudConnectorService } from '@/lib/connectors/service.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

interface RouteContext {
  params: Promise<{ installationId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.installation.delete',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireConnectorSameOrigin(request);
    const { installationId } = await context.params;
    const installation = await cloudConnectorService.disconnect(installationId);
    await logRequestSecurityEvent(request, security.context, {
      details: { outcome: 'success', status: installation.status },
      eventType: 'connector.uninstalled',
      targetResource: `connector:${installation.id}`,
    });
    return connectorResponse(installation);
  } catch (error) {
    return connectorErrorResponse(error);
  }
}
