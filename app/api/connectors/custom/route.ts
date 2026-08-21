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
      bucketPrefix: 'api.connectors.custom.create',
      maxHits: 20,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const installation = await cloudConnectorService.registerCustom(
      await readConnectorJson(request),
    );
    await logRequestSecurityEvent(request, security.context, {
      details: {
        authType: installation.authType,
        custom: true,
        outcome: 'success',
        status: installation.status,
      },
      eventType: 'connector.installed',
      targetResource: `connector:${installation.id}`,
    });
    return connectorResponse(installation, 201);
  } catch (error) {
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'custom_register');
    return connectorErrorResponse(error);
  }
}
