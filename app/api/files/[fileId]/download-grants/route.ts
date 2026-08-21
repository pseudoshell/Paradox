import { type NextRequest } from 'next/server';
import { cloudFileDownloadService } from '@/lib/files/download-service.server';
import {
  fileApiErrorResponse,
  fileDownloadGrantResponse,
  readFileJson,
  requireFileSameOrigin,
} from '@/lib/files/http.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface DownloadGrantRouteContext {
  params: Promise<{ fileId: string }>;
}

export async function POST(
  request: NextRequest,
  routeContext: DownloadGrantRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.files.download-grants',
      maxHits: 120,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireFileSameOrigin(request);
    const { fileId } = await routeContext.params;
    const input = await readFileJson(request);
    const grant = await cloudFileDownloadService.createGrant(fileId, input);
    return fileDownloadGrantResponse(grant);
  } catch (error) {
    return fileApiErrorResponse(error);
  }
}
