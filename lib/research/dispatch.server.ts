import 'server-only';

import { runs, tasks } from '@trigger.dev/sdk';
import { assertTriggerSecretKey } from '@/lib/trigger/config';
import {
  createResearchTriggerRequest,
  parseResearchDispatchReceipt,
  type ResearchDispatchReceipt,
  type ResearchTaskPayload,
} from './task-contract';

interface TriggerTaskClient {
  trigger(
    taskId: string,
    payload: ResearchTaskPayload,
    options: ReturnType<typeof createResearchTriggerRequest>['options'],
  ): Promise<unknown>;
}

interface TriggerRunClient {
  cancel(runId: string): Promise<unknown>;
}

type TriggerSecretResolver = () => string | undefined;

const sdkTaskClient: TriggerTaskClient = {
  trigger: (taskId, payload, options) => tasks.trigger(
    taskId,
    payload,
    options,
  ),
};
const sdkRunClient: TriggerRunClient = {
  cancel: (runId) => runs.cancel(runId),
};

export class ResearchWorkflowDispatcher {
  constructor(
    private readonly client: TriggerTaskClient = sdkTaskClient,
    private readonly resolveSecret: TriggerSecretResolver =
      () => process.env.TRIGGER_SECRET_KEY,
    private readonly runClient: TriggerRunClient = sdkRunClient,
  ) {}

  async dispatch(payload: ResearchTaskPayload): Promise<ResearchDispatchReceipt> {
    assertTriggerSecretKey(this.resolveSecret());
    const request = createResearchTriggerRequest(payload);
    const handle = await this.client.trigger(
      request.taskId,
      request.payload,
      request.options,
    );
    return parseResearchDispatchReceipt(handle);
  }

  async cancel(workflowExecutionId: string): Promise<void> {
    assertTriggerSecretKey(this.resolveSecret());
    if (!/^run_[A-Za-z0-9_-]{1,200}$/.test(workflowExecutionId)) {
      throw new Error('The durable workflow identifier is invalid.');
    }
    await this.runClient.cancel(workflowExecutionId);
  }
}

export const researchWorkflowDispatcher = new ResearchWorkflowDispatcher();
