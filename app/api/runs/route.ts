import { type NextRequest } from 'next/server';
import { runApiErrorResponse, runResponse } from '@/lib/runs/http.server';
import { runPersistenceService } from '@/lib/runs/service.server';
import { parseRunId } from '@/lib/runs/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.runs.read',
      maxHits: 120,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const runIdParam = request.nextUrl.searchParams.get('runId');
    const chatIdParam = request.nextUrl.searchParams.get('chatId');

    if (runIdParam) {
      const runId = parseRunId(runIdParam);
      const run = await runPersistenceService.readRun(runId);
      return runResponse(run, 200);
    }

    if (chatIdParam) {
      const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
      const client = createSupabaseAdminClient();
      const { data, error } = await client
        .from('generation_runs')
        .select('*')
        .eq('chat_id', chatIdParam)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !data) {
        return runApiErrorResponse(new Error('No run found for the specified chat.'));
      }
      return Response.json({ data }, { status: 200 });
    }

    return runApiErrorResponse(new Error('Missing required runId or chatId parameter.'));
  } catch (error) {
    return runApiErrorResponse(error);
  }
}

