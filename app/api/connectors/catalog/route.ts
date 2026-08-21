export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
} from '@/lib/connectors/http.server';
import { cloudConnectorService } from '@/lib/connectors/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export async function GET(request: Request) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.catalog.read',
      maxHits: 120,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get('limit') ?? 50);
    return connectorResponse(await cloudConnectorService.listCatalog({
      afterId: null,
      limit,
    }));
  } catch (error) {
    return connectorErrorResponse(error);
  }
}
