import 'server-only';

import { type NextRequest, NextResponse } from 'next/server';
import { requireServerActorContext } from '@/lib/auth/server';
import { cloudFileDeleteService } from '@/lib/files/delete-service.server';
import { cloudFileRepository } from '@/lib/files/repository.server';
import { PRIVATE_FILE_BUCKET, isInlineDisplayable, normalizeMimeType } from '@/lib/files/storage';
import {
  fileApiErrorResponse,
  fileDeletionResponse,
  requireFileSameOrigin,
} from '@/lib/files/http.server';
import { parseFileId } from '@/lib/files/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface FileRouteContext {
  params: Promise<{ fileId: string }>;
}

/**
 * First-Party Session-Authenticated Media Streaming Endpoint
 * - Enforces session cookie authentication (blocks unauthorized access in incognito windows)
 * - Verifies PostgreSQL workspace-level authorization via file_read RPC
 * - Streams file binary directly from private Supabase Storage without exposing raw cloud URLs
 */
export async function GET(
  request: NextRequest,
  routeContext: FileRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.files.read',
      maxHits: 120,
      windowType: '1m',
      requireSameOrigin: false, // Browser top-level navigation ('Open in new tab') does not send Origin header
    });
    if (security instanceof Response) return security;

    const { fileId } = await routeContext.params;
    const parsedFileId = parseFileId(fileId);
    const context = await requireServerActorContext();
    const file = await cloudFileRepository.read(context, parsedFileId);

    const isDownload = request.nextUrl.searchParams.get('download') === '1';
    const inlineEligible = isInlineDisplayable(file.mimeType);
    const disposition = isDownload || !inlineEligible ? 'attachment' : 'inline';
    const contentType = inlineEligible
      ? normalizeMimeType(file.mimeType)
      : 'application/octet-stream';
    const safeFilename = encodeURIComponent(file.originalFilename || 'file');

    const client = createSupabaseAdminClient();
    const { data, error } = await client.storage
      .from(PRIVATE_FILE_BUCKET)
      .download(file.storageObjectKey);

    if (error || !data) {
      return new NextResponse(
        JSON.stringify({ error: 'File not found or storage object unavailable' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${safeFilename}`,
        'Cache-Control': 'private, max-age=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return fileApiErrorResponse(error);
  }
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
