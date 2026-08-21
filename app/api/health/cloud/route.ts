import { getCompositeCloudHealth } from '@/lib/observability/health.server';
import { resolveRequestId } from '@/lib/observability/request-id';
import { isAuthorizedBearerRequest } from '@/lib/security/bearer-authorization.server';

export const dynamic = 'force-dynamic';

/**
 * Unauthenticated callers receive a shallow liveness summary so external
 * uptime monitors never expose per-service infrastructure detail. Operators
 * presenting the maintenance bearer secret receive the full composite
 * readiness report.
 */
export async function GET(request: Request) {
  const requestId = resolveRequestId(request);
  const authorized = isAuthorizedBearerRequest(request, process.env.CRON_SECRET);

  const health = await getCompositeCloudHealth(requestId);
  const httpStatus = health.status === 'unavailable' ? 503 : 200;

  const body = authorized ? health : {
    requestId: health.requestId,
    status: health.status,
    timestamp: health.timestamp,
    uptimeSeconds: health.uptimeSeconds,
  };

  return Response.json(body, {
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'x-request-id': requestId,
    },
    status: httpStatus,
  });
}
