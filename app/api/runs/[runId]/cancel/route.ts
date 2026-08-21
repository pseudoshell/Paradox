import { type NextRequest } from 'next/server';
import { auditRunCancelled } from '@/lib/security/cloud-audit.server';
import {
  requireRunSameOrigin,
  runApiErrorResponse,
  runResponse,
  runTransitionReceiptResponse,
} from '@/lib/runs/http.server';
import { RunRepositoryError } from '@/lib/runs/repository';
import { runEventRepository } from '@/lib/runs/repository.server';
import { runPersistenceService } from '@/lib/runs/service.server';
import { parseRunId } from '@/lib/runs/validation';
import { researchWorkflowDispatcher } from '@/lib/research/dispatch.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.runs.cancel',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireRunSameOrigin(request);
    const { runId: rawRunId } = await params;
    const runId = parseRunId(rawRunId);
    const context = security.context;

    const currentRun = await runEventRepository.readRun(context, runId);
    if (
      currentRun.operationType === 'research'
      && currentRun.workflowExecutionId
      && !['cancelled', 'expired', 'failed', 'succeeded'].includes(currentRun.status)
    ) {
      await researchWorkflowDispatcher.cancel(currentRun.workflowExecutionId);
    }

    const latestRun = await runEventRepository.readRun(context, runId);
    if (latestRun.status === 'cancelled') {
      await auditRunCancelled(request, context, {
        attempt: latestRun.attempt,
        operation: latestRun.operationType,
        replayed: true,
        runId: latestRun.id,
      });
      return runResponse(latestRun, 200);
    }

    try {
      const receipt = await runPersistenceService.transitionRun({
        attempt: latestRun.attempt,
        expectedStatus: latestRun.status,
        payload: { reason: 'user_cancelled' },
        producer: 'paradox.api',
        producerEventId: `cancel-${runId}-${latestRun.attempt}`,
        runId,
        status: 'cancelled',
        type: 'run.cancelled',
      });

      await auditRunCancelled(request, context, {
        attempt: receipt.attempt,
        operation: latestRun.operationType,
        replayed: receipt.replayed,
        runId: receipt.runId,
      });

      return runTransitionReceiptResponse(receipt, 200);
    } catch (error) {
      if (
        error instanceof RunRepositoryError
        && ['RUN_CONFLICT', 'RUN_INVALID_STATE'].includes(error.code)
      ) {
        const reconciledRun = await runEventRepository.readRun(context, runId);
        if (reconciledRun.status === 'cancelled') {
          await auditRunCancelled(request, context, {
            attempt: reconciledRun.attempt,
            operation: reconciledRun.operationType,
            replayed: true,
            runId: reconciledRun.id,
          });
          return runResponse(reconciledRun, 200);
        }
      }
      throw error;
    }
  } catch (error) {
    return runApiErrorResponse(error);
  }
}
