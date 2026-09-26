import { type NextRequest } from 'next/server';
import { runApiErrorResponse, runResponse } from '@/lib/runs/http.server';
import { RunRepositoryError } from '@/lib/runs/repository';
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
      try {
        const run = await runPersistenceService.readLatestRunForChat(chatIdParam);
        return runResponse(run, 200);
      } catch (err: any) {
        if (err?.code === 'RUN_NOT_FOUND') {
          return Response.json({ data: null }, { status: 200 });
        }
        throw err;
      }
    }

    return runApiErrorResponse(
      new RunRepositoryError(
        'INVALID_RUN_REQUEST',
        'Missing required runId or chatId parameter.',
        false,
      ),
    );
  } catch (error) {
    return runApiErrorResponse(error);
  }
}

