export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { connectorToolService } from '@/lib/connectors/tool-service.server';
import { auditConnectorEgressDenied } from '@/lib/connectors/audit.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

interface RouteContext {
  params: Promise<{ installationId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.tools.read',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const { installationId } = await context.params;
    const tools = await connectorToolService.list(installationId);
    return connectorResponse({ tools });
  } catch (error) {
    return connectorErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.tools.sync',
      maxHits: 20,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const { installationId } = await context.params;
    const receipt = await connectorToolService.sync(installationId);
    await logRequestSecurityEvent(request, security.context, {
      details: {
        outcome: 'success',
        serverVersion: receipt.serverVersion,
        skippedTools: receipt.skipped,
        toolCount: receipt.tools.length,
      },
      eventType: 'connector.discovered',
      targetResource: `connector:${receipt.installationId}`,
    });
    return connectorResponse(receipt);
  } catch (error) {
    const candidateCode = (error as { code?: unknown })?.code;
    const errorCode = typeof candidateCode === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(candidateCode)
      ? candidateCode
      : 'CONNECTOR_TOOL_SYNC_FAILED';
    const params = await context.params.catch(() => ({ installationId: 'unknown' }));
    console.error('[CONNECTOR_TOOL_SYNC_ERROR]', {
      code: errorCode,
      installationId: /^[0-9a-f-]{36}$/i.test(params.installationId) ? params.installationId : 'unknown',
    });
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'tool_sync');
    return connectorErrorResponse(error);
  }
}
