import 'server-only';

import { type NextRequest } from 'next/server';
import { cloudFileDeleteService } from '@/lib/files/delete-service.server';
import {
  fileApiErrorResponse,
  fileDeletionResponse,
  requireFileSameOrigin,
} from '@/lib/files/http.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface FileRouteContext {
  params: Promise<{ fileId: string }>;
}

export async function DELETE(
  request: NextRequest,
  routeContext: FileRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.files.delete',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireFileSameOrigin(request);
    const { fileId } = await routeContext.params;
    const receipt = await cloudFileDeleteService.delete(fileId);
    await logRequestSecurityEvent(request, security.context, {
      details: { outcome: 'success', status: receipt.status },
      eventType: 'file.deleted',
      targetResource: `file:${receipt.fileId}`,
    });
    return fileDeletionResponse(receipt);
  } catch (error) {
    return fileApiErrorResponse(error);
  }
}
