import { getCompositeCloudHealth } from '@/lib/observability/health.server';
import { resolveRequestId } from '@/lib/observability/request-id';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const requestId = resolveRequestId(request);
  const health = await getCompositeCloudHealth(requestId);

  const httpStatus = health.status === 'unavailable' ? 503 : 200;

  return Response.json(health, {
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'x-request-id': requestId,
    },
    status: httpStatus,
  });
}

