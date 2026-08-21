export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import {
  connectorErrorResponse,
  connectorResponse,
  readConnectorJson,
  requireConnectorSameOrigin,
} from '@/lib/connectors/http.server';
import { auditConnectorEgressDenied } from '@/lib/connectors/audit.server';
import { connectorMcpExecutionService } from '@/lib/connectors/mcp-execution.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import type { RequestSecurityResult } from '@/lib/security/request-guard.server';

interface RouteContext {
  params: Promise<{ installationId: string; toolName: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  let security: RequestSecurityResult | null = null;
  try {
    const result = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.connectors.tools.execute',
      maxHits: 30,
      windowType: '1m',
    });
    if (result instanceof Response) return result;
    security = result;
    requireConnectorSameOrigin(request);
    const { installationId, toolName } = await context.params;
    const body = await readConnectorJson(request);
    const input = body && typeof body === 'object' && !Array.isArray(body)
      ? body as Record<string, unknown>
      : {};
    const receipt = await connectorMcpExecutionService.execute({
      arguments: input.arguments,
      installationId,
      schemaHash: input.schemaHash,
      toolName,
    });
    return connectorResponse(receipt);
  } catch (error) {
    await auditConnectorEgressDenied(request, security?.context ?? null, error, 'tool_execute');
    return connectorErrorResponse(error);
  }
}

