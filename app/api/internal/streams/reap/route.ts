import 'server-only';

import { reapWithDefaults } from '@/lib/streaming/stream-reaper.server';
import { isAuthorizedBearerRequest } from '@/lib/security/bearer-authorization.server';
import { parseFileMaintenanceSecret } from '@/lib/files/maintenance-env';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const runtime = 'nodejs';

/**
 * Periodic sweep entry point for a scheduler. Chat traffic also triggers this
 * on its own, so a missing cron delays recovery rather than losing it.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isAuthorizedBearerRequest(request, parseFileMaintenanceSecret(process.env.CRON_SECRET))) {
    return Response.json(
      { code: 'UNAUTHORIZED', message: 'Maintenance authorization is required.' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  try {
    const summary = await reapWithDefaults();
    return Response.json(summary, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.warn('[Stream Reaper] Sweep failed:', error);
    return Response.json(
      { code: 'STREAM_REAP_UNAVAILABLE', message: 'The sweep is temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
}

export const GET = POST;
