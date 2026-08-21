import 'server-only';

import { cloudFileCleanupService } from '@/lib/files/cleanup-service.server';
import { isAuthorizedFileCleanupRequest } from '@/lib/files/maintenance-auth.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  if (!isAuthorizedFileCleanupRequest(request)) {
    return Response.json(
      { code: 'UNAUTHORIZED', message: 'Maintenance authorization is required.' },
      { headers: { 'Cache-Control': 'private, no-store' }, status: 401 },
    );
  }

  try {
    const summary = await cloudFileCleanupService.runBatch();
    return Response.json(summary, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json(
      {
        code: 'FILE_CLEANUP_UNAVAILABLE',
        message: 'Private file cleanup is temporarily unavailable.',
      },
      { headers: { 'Cache-Control': 'private, no-store' }, status: 503 },
    );
  }
}
