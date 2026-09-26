import type { ProductId } from '@/lib/cloud/ids';
import type {
  AppendRunEventCommand,
  ClaimResearchWorkflowRequest,
  CheckpointResearchRunCommand,
  GenerationRunRecord,
  ListRunEventsQuery,
  RunEventPage,
  RunEventRecord,
  RunTransitionReceipt,
  TransitionRunCommand,
} from './types';

export interface RunActorScope {
  actorId: ProductId;
  workspaceId: ProductId;
}

export interface RunEventRepository {
  appendEvent(
    context: RunActorScope,
    command: AppendRunEventCommand,
  ): Promise<RunEventRecord>;
  listEvents(
    context: RunActorScope,
    query: ListRunEventsQuery,
  ): Promise<RunEventPage>;
  readRun(
    context: RunActorScope,
    runId: ProductId,
  ): Promise<GenerationRunRecord>;
  readLatestRunForChat(
    context: RunActorScope,
    chatId: ProductId,
  ): Promise<GenerationRunRecord>;
  claimResearchWorkflow(
    context: RunActorScope,
    request: ClaimResearchWorkflowRequest,
  ): Promise<GenerationRunRecord>;
  checkpointResearchRun(
    context: RunActorScope,
    command: CheckpointResearchRunCommand,
  ): Promise<GenerationRunRecord>;
  transitionRun(
    context: RunActorScope,
    command: TransitionRunCommand,
  ): Promise<RunTransitionReceipt>;
}

export type RunRepositoryErrorCode =
  | 'INVALID_RUN_REQUEST'
  | 'RUN_CONFLICT'
  | 'RUN_FORBIDDEN'
  | 'RUN_INVALID_STATE'
  | 'RUN_NOT_FOUND'
  | 'RUN_PERSISTENCE_UNAVAILABLE';

export class RunRepositoryError extends Error {
  readonly code: RunRepositoryErrorCode;
  readonly retryable: boolean;

  constructor(
    code: RunRepositoryErrorCode,
    message: string,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'RunRepositoryError';
    this.code = code;
    this.retryable = retryable;
  }
}
