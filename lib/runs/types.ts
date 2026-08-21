import type { ProductId } from '@/lib/cloud/ids';

export type GenerationRunStatus =
  | 'cancelled'
  | 'expired'
  | 'failed'
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'waiting';
export type GenerationOperationType =
  | 'artifact'
  | 'chat'
  | 'connector'
  | 'research';

export const RUN_EVENT_TYPES = [
  'run.accepted',
  'run.started',
  'run.waiting',
  'run.progress',
  'message.delta',
  'message.checkpoint',
  'tool.started',
  'tool.completed',
  'tool.failed',
  'artifact.started',
  'artifact.delta',
  'artifact.checkpoint',
  'artifact.completed',
  'artifact.failed',
  'run.succeeded',
  'run.failed',
  'run.cancel_requested',
  'run.cancelled',
] as const;

export type RunEventType = (typeof RUN_EVENT_TYPES)[number] | (string & {});

export type RunEventPayload = Readonly<Record<string, unknown>>;

export interface GenerationRunRecord {
  attempt: number;
  cancellationRequestedAt: string | null;
  chatId: ProductId;
  checkpoint: RunEventPayload;
  credentialId: ProductId | null;
  credentialSource: 'byok' | 'platform';
  createdAt: string;
  errorCode: string | null;
  errorMessage: string | null;
  id: ProductId;
  idempotencyKey: string;
  initiatedByActorId: ProductId;
  modelId: string | null;
  nextEventSequence: number;
  operationType: GenerationOperationType;
  outputMessageId: ProductId | null;
  provider: string | null;
  requestHash: string;
  requestMessageId: ProductId | null;
  startedAt: string | null;
  status: GenerationRunStatus;
  terminalAt: string | null;
  updatedAt: string;
  usage: RunEventPayload;
  workflowExecutionId: string | null;
  workspaceId: ProductId;
}

export interface RunEventRecord {
  attempt: number;
  commandHash: string | null;
  id: ProductId;
  occurredAt: string;
  payload: RunEventPayload;
  producer: string;
  producerEventId: string | null;
  runId: ProductId;
  schemaVersion: number;
  sequence: number;
  traceId: ProductId | null;
  type: string;
  workspaceId: ProductId;
}

export interface RunEventPage {
  items: RunEventRecord[];
  nextSequence: number | null;
}

export interface ListRunEventsQuery {
  afterSequence: number;
  limit: number;
  runId: ProductId;
}

export interface ClaimResearchWorkflowRequest {
  attempt: number;
  runId: ProductId;
  workflowExecutionId: string;
}

export interface CheckpointResearchRunCommand {
  attempt: number;
  checkpoint: RunEventPayload;
  commandHash: string;
  eventId: ProductId;
  payload: RunEventPayload;
  producerEventId: string;
  runId: ProductId;
}

export interface AppendRunEventRequest {
  attempt: number;
  payload: RunEventPayload;
  producer: string;
  producerEventId: string;
  runId: ProductId;
  traceId: ProductId | null;
  type: string;
}

export interface AppendRunEventCommand extends AppendRunEventRequest {
  eventId: ProductId;
}

export interface TransitionRunRequest extends AppendRunEventRequest {
  checkpoint: RunEventPayload | null;
  errorCode: string | null;
  errorMessage: string | null;
  expectedStatus: GenerationRunStatus;
  outputContent: string | null;
  status: Exclude<GenerationRunStatus, 'queued'>;
  usage: RunEventPayload | null;
}

export interface TransitionRunCommand extends TransitionRunRequest {
  commandHash: string;
  eventId: ProductId;
}

export interface RunTransitionReceipt {
  attempt: number;
  eventId: ProductId;
  eventSequence: number;
  outputMessageId: ProductId | null;
  outputMessageStatus:
    | 'cancelled'
    | 'completed'
    | 'failed'
    | 'streaming'
    | null;
  replayed: boolean;
  runId: ProductId;
  status: GenerationRunStatus;
  updatedAt: string;
}
