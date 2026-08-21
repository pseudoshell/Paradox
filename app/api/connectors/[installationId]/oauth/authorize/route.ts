export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { connectorOAuthService } from '@/lib/connectors/oauth-service.server';
import { auditConnectorEgressDenied } from '@/lib/connectors/audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

interface RouteContext {
  params: Promise<{ installationId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.oauth.authorize',
      maxHits: 10,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const { installationId } = await context.params;
    return connectorResponse(
      await connectorOAuthService.prepareAuthorization(installationId),
    );
  } catch (error) {
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'oauth_authorize');
    return connectorErrorResponse(error);
  }
}
