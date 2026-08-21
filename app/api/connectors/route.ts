export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  readConnectorJson,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { cloudConnectorService } from '@/lib/connectors/service.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export async function GET(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get('limit') ?? 50);
    return connectorResponse(await cloudConnectorService.listInstallations({
      cursor: null,
      limit,
    }));
  } catch (error) {
    return connectorErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireConnectorSameOrigin(request);
    const installation = await cloudConnectorService.install(
      await readConnectorJson(request),
    );
    await logRequestSecurityEvent(request, security.context, {
      details: {
        authType: installation.authType,
        catalogId: installation.catalogId,
        outcome: 'success',
        status: installation.status,
      },
      eventType: 'connector.installed',
      targetResource: `connector:${installation.id}`,
    });
    return connectorResponse(installation, 201);
  } catch (error) {
    return connectorErrorResponse(error);
  }
}
