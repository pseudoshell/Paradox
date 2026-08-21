import { type NextRequest } from 'next/server';
import { cloudFileFinalizeService } from '@/lib/files/finalize-service.server';
import {
  fileApiErrorResponse,
  fileMutationResponse,
  readFileJson,
  requireFileSameOrigin,
} from '@/lib/files/http.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

interface FinalizeRouteContext {
  params: Promise<{ fileId: string }>;
}

export async function POST(
  request: NextRequest,
  routeContext: FinalizeRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.files.finalize',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireFileSameOrigin(request);
    const { fileId } = await routeContext.params;
    const input = await readFileJson(request);
    const file = await cloudFileFinalizeService.finalize(fileId, input);
    await logRequestSecurityEvent(request, security.context, {
      details: {
        mimeType: file.mimeType,
        outcome: 'success',
        purpose: file.purpose,
        status: file.status,
      },
      eventType: 'file.uploaded',
      targetResource: `file:${file.id}`,
    });
    return fileMutationResponse(file);
  } catch (error) {
    return fileApiErrorResponse(error);
  }
}
