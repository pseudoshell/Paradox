import 'server-only';

import { createHash } from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { requireServerActorContext } from '@/lib/auth/server';
import { cloudFileDeleteService } from '@/lib/files/delete-service.server';
import { cloudFileRepository } from '@/lib/files/repository.server';
import { fileObjectStorage } from '@/lib/files/storage.server';
import {
  PRIVATE_FILE_BUCKET,
  assertDownloadTarget,
  isInlineDisplayable,
  normalizeMimeType,
} from '@/lib/files/storage';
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
    // The row must be a validated, ready object whose key matches its owner
    // before any bytes leave storage. Readiness is the whole gate: the 24-hour
    // clock on a row bounds upload staging, and a file that reached `ready` is
    // served until it is deleted.
    assertDownloadTarget(file, PRIVATE_FILE_BUCKET);

    const isDownload = request.nextUrl.searchParams.get('download') === '1';
    const inlineEligible = isInlineDisplayable(file.mimeType);
    const disposition = isDownload || !inlineEligible ? 'attachment' : 'inline';
    const contentType = inlineEligible
      ? normalizeMimeType(file.mimeType)
      : 'application/octet-stream';
    const safeFilename = encodeURIComponent(file.originalFilename || 'file');

    const responseHeaders: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Disposition': `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${safeFilename}`,
      'Cache-Control': 'private, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    };

    // A PDF viewer or a video seeks in ranges before it shows anything, and it
    // must not pay for the whole object per request. Ranges stream straight
    // through from storage; a whole-file read below still verifies every byte.
    const requestedRange = request.headers.get('range');
    if (requestedRange) {
      const capability = await fileObjectStorage.createDownloadCapability(file, {
        disposition,
        filename: file.originalFilename || 'file',
      });
      const upstream = await fetch(capability.signedUrl, {
        headers: { Range: requestedRange },
        cache: 'no-store',
      });
      const total = Number(upstream.headers.get('content-range')?.split('/')[1]);
      if (
        !upstream.ok
        || !upstream.body
        || (Number.isFinite(total) && total !== file.verifiedByteSize)
      ) {
        return new NextResponse(
          JSON.stringify({ error: 'File not found or storage object unavailable' }),
          { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
        );
      }
      const headers = new Headers(responseHeaders);
      const contentRange = upstream.headers.get('content-range');
      const contentLength = upstream.headers.get('content-length');
      if (contentRange) headers.set('Content-Range', contentRange);
      if (contentLength) headers.set('Content-Length', contentLength);
      return new NextResponse(upstream.body, { status: upstream.status, headers });
    }

    const etag = file.checksumSha256 ? `"${file.checksumSha256.toLowerCase()}-${file.verifiedByteSize}"` : null;
    if (etag && request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: { ETag: etag, 'Cache-Control': responseHeaders['Cache-Control'], 'Accept-Ranges': 'bytes' },
      });
    }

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

    const bytes = Buffer.from(await data.arrayBuffer());
    const expectedBytes = file.verifiedByteSize;
    const expectedChecksum = file.checksumSha256?.toLowerCase();
    const actualChecksum = createHash('sha256').update(bytes).digest('hex');
    if (
      expectedBytes === null
      || expectedChecksum === null
      || bytes.byteLength !== expectedBytes
      || actualChecksum !== expectedChecksum
    ) {
      console.error(
        `[Files] Integrity mismatch for file ${parsedFileId}: expected ${expectedBytes} bytes / ${expectedChecksum ?? 'no checksum'}, got ${bytes.byteLength} bytes / ${actualChecksum}`,
      );
      return new NextResponse(
        JSON.stringify({ error: 'The stored file failed its integrity check.' }),
        { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
      );
    }

    return new NextResponse(bytes, {
      status: 200,
      headers: etag ? { ...responseHeaders, ETag: etag } : responseHeaders,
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
