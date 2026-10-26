import 'server-only';

import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  RunRepositoryError,
  type RunActorScope,
  type RunEventRepository,
} from './repository';
import type {
  AppendRunEventCommand,
  ClaimResearchWorkflowRequest,
  CheckpointResearchRunCommand,
  GenerationRunRecord,
  ListRunEventsQuery,
  RunEventPage,
  RunEventPayload,
  RunEventRecord,
  RunTransitionReceipt,
  TransitionRunCommand,
} from './types';

const jsonObjectSchema = z.record(z.string(), z.unknown());
const runStatusSchema = z.enum([
  'queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'expired',
]);
const runRowSchema = z.object({
  attempt: z.coerce.number().int().safe().nonnegative(),
  cancellation_requested_at: z.string().nullable(),
  chat_id: z.string().uuid(),
  checkpoint: jsonObjectSchema,
  credential_id: z.string().uuid().nullable(),
  credential_source: z.enum(['byok', 'platform']),
  created_at: z.string(),
  error_code: z.string().nullable(),
  error_message: z.string().nullable(),
  id: z.string().uuid(),
  idempotency_key: z.string(),
  initiated_by_actor_id: z.string().uuid(),
  model_id: z.string().nullable(),
  next_event_sequence: z.coerce.number().int().safe().nonnegative(),
  operation_type: z.enum(['chat', 'research', 'artifact', 'connector']),
  output_message_id: z.string().uuid().nullable(),
  provider: z.string().nullable(),
  request_hash: z.string(),
  request_message_id: z.string().uuid().nullable(),
  started_at: z.string().nullable(),
  status: runStatusSchema,
  terminal_at: z.string().nullable(),
  updated_at: z.string(),
  usage: jsonObjectSchema,
  workflow_execution_id: z.string().nullable(),
  workspace_id: z.string().uuid(),
});
const eventRowSchema = z.object({
  attempt: z.coerce.number().int().safe().positive(),
  command_hash: z.string().nullable(),
  id: z.string().uuid(),
  occurred_at: z.string(),
  payload: jsonObjectSchema,
  producer: z.string(),
  producer_event_id: z.string().nullable(),
  run_id: z.string().uuid(),
  schema_version: z.coerce.number().int().positive(),
  sequence: z.coerce.number().int().safe().positive(),
  trace_id: z.string().uuid().nullable(),
  type: z.string(),
  workspace_id: z.string().uuid(),
});
const transitionReceiptSchema = z.object({
  attempt: z.coerce.number().int().safe().positive(),
  event_id: z.string().uuid(),
  event_sequence: z.coerce.number().int().safe().positive(),
  output_message_id: z.string().uuid().nullable(),
  output_message_status: z.enum([
    'streaming', 'completed', 'failed', 'cancelled',
  ]).nullable(),
  replayed: z.boolean(),
  run_id: z.string().uuid(),
  run_status: runStatusSchema,
  updated_at: z.string(),
});


export class SupabaseRunEventRepository implements RunEventRepository {
  async readRun(
    context: RunActorScope,
    runId: ProductId,
  ): Promise<GenerationRunRecord> {
    const data = await this.singleRpc('run_read', {
      target_actor_id: context.actorId,
      target_run_id: runId,
      target_workspace_id: context.workspaceId,
    });
    return parseRun(data);
  }

  async readLatestRunForChat(
    context: RunActorScope,
    chatId: ProductId,
  ): Promise<GenerationRunRecord> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('generation_runs')
      .select('*')
      .eq('workspace_id', context.workspaceId)
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw mapRepositoryError(error);
    if (!data) {
      throw new RunRepositoryError(
        'RUN_NOT_FOUND',
        'No run found for the specified chat.',
        false,
      );
    }
    return parseRun(data);
  }

  async claimResearchWorkflow(
    context: RunActorScope,
    request: ClaimResearchWorkflowRequest,
  ): Promise<GenerationRunRecord> {
    const data = await this.singleRpc('research_claim_workflow', {
      target_actor_id: context.actorId,
      target_attempt: request.attempt,
      target_run_id: request.runId,
      target_workflow_execution_id: request.workflowExecutionId,
      target_workspace_id: context.workspaceId,
    });
    return parseRun(data);
  }

  async checkpointResearchRun(
    context: RunActorScope,
    command: CheckpointResearchRunCommand,
  ): Promise<GenerationRunRecord> {
    const data = await this.singleRpc('research_checkpoint', {
      proposed_event_id: command.eventId,
      target_actor_id: context.actorId,
      target_attempt: command.attempt,
      target_checkpoint: command.checkpoint as Json,
      target_command_hash: command.commandHash,
      target_payload: command.payload as Json,
      target_producer_event_id: command.producerEventId,
      target_run_id: command.runId,
      target_workspace_id: context.workspaceId,
    });
    return parseRun(data);
  }

  async listEvents(
    context: RunActorScope,
    query: ListRunEventsQuery,
  ): Promise<RunEventPage> {
    const client = createSupabaseAdminClient();
    const response = await client.rpc('run_list_events', {
      target_actor_id: context.actorId,
      target_after_sequence: query.afterSequence,
      target_limit: query.limit + 1,
      target_run_id: query.runId,
      target_workspace_id: context.workspaceId,
    });
    if (response.error) throw mapRepositoryError(response.error);
    const data = Array.isArray(response.data) ? response.data : [];
    const records = data.map(parseEvent);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    return {
      items,
      nextSequence:
        hasNextPage && items.length > 0
          ? items[items.length - 1].sequence
          : null,
    };
  }

  async appendEvent(
    context: RunActorScope,
    command: AppendRunEventCommand,
  ): Promise<RunEventRecord> {
    const data = await this.singleRpc('run_append_event', {
      proposed_event_id: command.eventId,
      target_actor_id: context.actorId,
      target_attempt: command.attempt,
      target_payload: command.payload as Json,
      target_producer: command.producer,
      target_producer_event_id: command.producerEventId,
      target_run_id: command.runId,
      target_trace_id: command.traceId,
      target_type: command.type,
      target_workspace_id: context.workspaceId,
    });
    return parseEvent(data);
  }

  async transitionRun(
    context: RunActorScope,
    command: TransitionRunCommand,
  ): Promise<RunTransitionReceipt> {
    const data = await this.singleRpc('run_transition', {
      proposed_event_id: command.eventId,
      target_actor_id: context.actorId,
      target_attempt: command.attempt,
      target_checkpoint: command.checkpoint as Json | null,
      target_command_hash: command.commandHash,
      target_error_code: command.errorCode,
      target_error_message: command.errorMessage,
      target_expected_status: command.expectedStatus,
      target_output_content: command.outputContent,
      target_payload: command.payload as Json,
      target_producer: command.producer,
      target_producer_event_id: command.producerEventId,
      target_run_id: command.runId,
      target_status: command.status,
      target_trace_id: command.traceId,
      target_type: command.type,
      target_usage: command.usage as Json | null,
      target_workspace_id: context.workspaceId,
    });
    return parseTransitionReceipt(data);
  }

  private async singleRpc<
    Name extends
      | 'run_append_event'
      | 'research_claim_workflow'
      | 'research_checkpoint'
      | 'run_read'
      | 'run_transition'
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const response = await client.rpc(name, args);
    if (response.error) throw mapRepositoryError(response.error);
    const data = Array.isArray(response.data) ? response.data[0] : response.data;
    if (!data) throw unavailableError();
    return data;
  }
}


export const runEventRepository = new SupabaseRunEventRepository();

function parseRun(value: unknown): GenerationRunRecord {
  try {
    const row = runRowSchema.parse(value);
    return {
      attempt: row.attempt,
      cancellationRequestedAt: row.cancellation_requested_at,
      chatId: row.chat_id as ProductId,
      checkpoint: row.checkpoint as RunEventPayload,
      credentialId: row.credential_id as ProductId | null,
      credentialSource: row.credential_source,
      createdAt: row.created_at,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      id: row.id as ProductId,
      idempotencyKey: row.idempotency_key,
      initiatedByActorId: row.initiated_by_actor_id as ProductId,
      modelId: row.model_id,
      nextEventSequence: row.next_event_sequence,
      operationType: row.operation_type,
      outputMessageId: row.output_message_id as ProductId | null,
      provider: row.provider,
      requestHash: row.request_hash,
      requestMessageId: row.request_message_id as ProductId | null,
      startedAt: row.started_at,
      status: row.status,
      terminalAt: row.terminal_at,
      updatedAt: row.updated_at,
      usage: row.usage as RunEventPayload,
      workflowExecutionId: row.workflow_execution_id,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function parseEvent(value: unknown): RunEventRecord {
  try {
    const row = eventRowSchema.parse(value);
    return {
      attempt: row.attempt,
      commandHash: row.command_hash,
      id: row.id as ProductId,
      occurredAt: row.occurred_at,
      payload: row.payload as RunEventPayload,
      producer: row.producer,
      producerEventId: row.producer_event_id,
      runId: row.run_id as ProductId,
      schemaVersion: row.schema_version,
      sequence: row.sequence,
      traceId: row.trace_id as ProductId | null,
      type: row.type,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function parseTransitionReceipt(value: unknown): RunTransitionReceipt {
  try {
    const row = transitionReceiptSchema.parse(value);
    return {
      attempt: row.attempt,
      eventId: row.event_id as ProductId,
      eventSequence: row.event_sequence,
      outputMessageId: row.output_message_id as ProductId | null,
      outputMessageStatus: row.output_message_status,
      replayed: row.replayed,
      runId: row.run_id as ProductId,
      status: row.run_status,
      updatedAt: row.updated_at,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(error: { code?: string } | null): RunRepositoryError {
  if (error?.code === '42501') {
    return new RunRepositoryError(
      'RUN_FORBIDDEN',
      'Run mutation is not permitted.',
      false,
    );
  }
  if (error?.code === 'P0002') {
    return new RunRepositoryError('RUN_NOT_FOUND', 'The run was not found.', false);
  }
  if (error?.code === 'P0004') {
    return new RunRepositoryError(
      'RUN_INVALID_STATE',
      'The run state transition is invalid.',
      false,
    );
  }
  if (error?.code === '23505') {
    return new RunRepositoryError(
      'RUN_CONFLICT',
      'The run command conflicts with existing state.',
      false,
    );
  }
  return unavailableError();
}

function unavailableError(): RunRepositoryError {
  return new RunRepositoryError(
    'RUN_PERSISTENCE_UNAVAILABLE',
    'Run persistence is unavailable.',
    true,
  );
}
