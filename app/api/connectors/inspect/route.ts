export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  readConnectorJson,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { cloudConnectorService } from '@/lib/connectors/service.server';
import { auditConnectorEgressDenied } from '@/lib/connectors/audit.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

export async function POST(request: Request) {
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.inspect',
      maxHits: 20,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const inspection = await cloudConnectorService.inspectAuth(
      await readConnectorJson(request),
    );
    await logRequestSecurityEvent(request, security.context, {
      details: {
        authType: inspection.authType,
        confidence: inspection.confidence,
        outcome: 'success',
        reason: inspection.reason,
      },
      eventType: 'connector.discovered',
      targetResource: 'connector:auth-inspection',
    });
    return connectorResponse(inspection);
  } catch (error) {
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'auth_inspection');
    return connectorErrorResponse(error);
  }
}
