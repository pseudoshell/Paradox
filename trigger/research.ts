import { AbortTaskRunError, task } from '@trigger.dev/sdk';
import { researchTaskExecutor } from '@/lib/research/execution.server';
import {
  isResearchCancellationError,
  ResearchTaskExecutionError,
} from '@/lib/research/execution';
import {
  RESEARCH_TASK_ID,
  type ResearchTaskPayload,
} from '@/lib/research/task-contract';

export const researchTask = task({
  id: RESEARCH_TASK_ID,
  queue: {
    concurrencyLimit: 8,
  },
  retry: {
    factor: 2,
    maxAttempts: 4,
    maxTimeoutInMs: 30_000,
    minTimeoutInMs: 1_000,
    randomize: true,
  },
  run: async (payload: ResearchTaskPayload, { ctx, signal }) => {
    try {
      return await researchTaskExecutor.execute(payload, ctx.run.id, signal);
    } catch (error) {
      if (signal.aborted || isResearchCancellationError(error)) {
        await researchTaskExecutor.finalizeCancellation(payload, ctx.run.id);
        throw new AbortTaskRunError('The research task was cancelled.');
      }
      const retryable = error instanceof ResearchTaskExecutionError
        && error.retryable
        && ctx.attempt.number < 4;
      if (retryable) throw error;
      await researchTaskExecutor.finalizeFailure(payload, ctx.run.id, error);
      throw new AbortTaskRunError('The research task failed permanently.');
    }
  },
});
