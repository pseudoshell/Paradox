import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type { Database, Json } from '@/lib/supabase/database.types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  ChatRepositoryError,
  type ChatMessageRepository,
} from './repository';
import type {
  AppendMessageCommand,
  BranchChatCommand,
  ChatSubmissionReceipt,
  ChatPage,
  ChatRecord,
  CreateChatCommand,
  ListChatsQuery,
  ListMessagesQuery,
  MessageDescriptor,
  MessagePage,
  MessageRecord,
  RenameChatCommand,
  SubmitChatCommand,
  SubmitResearchCommand,
} from './types';

const numericPositionSchema = z.union([
  z.number().int().safe(),
  z.string().transform((val) => {
    const num = Number(val);
    if (!Number.isSafeInteger(num)) throw new Error('Invalid integer position');
    return num;
  }),
]);

const chatRowSchema = z.object({
  archived_at: z.string().nullable().optional().default(null),
  branch_at_position: numericPositionSchema.nullable().optional().default(null),
  created_at: z.string(),
  created_by_actor_id: z.string(),
  deleted_at: z.string().nullable().optional().default(null),
  id: z.string(),
  mode: z.enum(['chat', 'search', 'research']),
  model_id: z.string().min(1).max(200),
  parent_chat_id: z.string().nullable().optional().default(null),
  title: z.string().min(1).max(200),
  updated_at: z.string(),
  workspace_id: z.string(),
});
const descriptorSchema = z.array(z.record(z.string(), z.unknown()));
const messageRowSchema = z.object({
  attachment_descriptors: descriptorSchema.optional().default([]),
  author_actor_id: z.string().nullable().optional().default(null),
  chat_id: z.string(),
  completed_at: z.string().nullable().optional().default(null),
  content: z.string(),
  created_at: z.string(),
  error_code: z.string().nullable().optional().default(null),
  error_message: z.string().nullable().optional().default(null),
  id: z.string(),
  model_id: z.string().nullable().optional().default(null),
  position: numericPositionSchema,
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  source_descriptors: descriptorSchema.optional().default([]),
  status: z.enum(['accepted', 'streaming', 'completed', 'failed', 'cancelled']),
  updated_at: z.string(),
  workspace_id: z.string(),
});

const submissionReceiptSchema = z.object({
  created_at: z.string(),
  initial_event_id: z.string().uuid(),
  initial_event_sequence: z.number().int().safe().positive(),
  output_message_id: z.string().uuid(),
  output_message_position: z.number().int().safe().nonnegative(),
  replayed: z.boolean(),
  request_message_id: z.string().uuid(),
  request_message_position: z.number().int().safe().nonnegative(),
  run_id: z.string().uuid(),
  run_status: z.enum([
    'queued',
    'running',
    'waiting',
    'succeeded',
    'failed',
    'cancelled',
    'expired',
  ]),
});

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function bindChatAttachments(
  context: ActorContext,
  chatId: ProductId,
  messageId: ProductId,
  descriptors?: unknown,
): Promise<void> {
  if (!Array.isArray(descriptors) || descriptors.length === 0) return;
  const fileIds: string[] = [];
  for (const item of descriptors) {
    if (typeof item !== 'object' || !item) continue;
    const desc = item as Record<string, unknown>;
    const fileId = desc.fileId || desc.id;
    if (typeof fileId === 'string' && UUID_FORMAT.test(fileId)) {
      fileIds.push(fileId);
    }
  }
  if (fileIds.length === 0) return;

  try {
    const client = createSupabaseAdminClient();
    await client
      .from('file_objects')
      .update({
        chat_id: chatId,
        message_id: messageId,
        purpose: 'chat-attachment',
      })
      .in('id', fileIds)
      .eq('workspace_id', context.workspaceId)
      .is('chat_id', null);
  } catch (err) {
    console.warn('Failed to bind chat attachments to chat:', err);
  }
}

export class SupabaseChatMessageRepository implements ChatMessageRepository {
  async branchChat(
    context: ActorContext,
    command: BranchChatCommand,
  ): Promise<ChatRecord> {
    const data = await this.singleRpc('chat_branch', {
      proposed_branch_chat_id: command.branchChatId,
      proposed_message_ids: command.messageIds,
      source_chat_id: command.sourceChatId,
      target_actor_id: context.actorId,
      target_branch_at_position: command.branchAtPosition,
      target_model_id: command.modelId,
      target_workspace_id: context.workspaceId,
    });
    return parseChat(data);
  }

  async submitChat(
    context: ActorContext,
    command: SubmitChatCommand,
  ): Promise<ChatSubmissionReceipt> {
    const data = await this.singleRpc('chat_submit', {
      proposed_event_id: command.initialEventId,
      proposed_output_message_id: command.outputMessageId,
      proposed_request_message_id: command.requestMessageId,
      proposed_run_id: command.runId,
      target_actor_id: context.actorId,
      target_attachment_descriptors: command.attachmentDescriptors as Json,
      target_chat_id: command.chatId,
      target_content: command.content,
      target_idempotency_key: command.idempotencyKey,
      target_model_id: command.modelId,
      target_provider: command.provider,
      target_request_hash: command.requestHash,
      target_workspace_id: context.workspaceId,
    });
    const receipt = parseSubmissionReceipt(data);
    await bindChatAttachments(
      context,
      command.chatId,
      command.requestMessageId,
      command.attachmentDescriptors,
    );
    return receipt;
  }

  async submitResearch(
    context: ActorContext,
    command: SubmitResearchCommand,
  ): Promise<ChatSubmissionReceipt> {
    const data = await this.singleRpc('research_submit', {
      proposed_event_id: command.initialEventId,
      proposed_output_message_id: command.outputMessageId,
      proposed_request_message_id: command.requestMessageId,
      proposed_run_id: command.runId,
      target_actor_id: context.actorId,
      target_attachment_descriptors: command.attachmentDescriptors as Json,
      target_chat_id: command.chatId,
      target_content: command.content,
      target_credential_id: command.credentialId,
      target_credential_source: command.credentialSource,
      target_idempotency_key: command.idempotencyKey,
      target_model_id: command.modelId,
      target_provider: command.provider,
      target_request_hash: command.requestHash,
      target_workspace_id: context.workspaceId,
    });
    const receipt = parseSubmissionReceipt(data);
    await bindChatAttachments(
      context,
      command.chatId,
      command.requestMessageId,
      command.attachmentDescriptors,
    );
    return receipt;
  }

  async createChat(
    context: ActorContext,
    command: CreateChatCommand,
  ): Promise<ChatRecord> {
    const data = await this.singleRpc('chat_create', {
      proposed_chat_id: command.chatId,
      target_actor_id: context.actorId,
      target_mode: command.mode,
      target_model_id: command.modelId,
      target_title: command.title,
      target_workspace_id: context.workspaceId,
    });
    return parseChat(data);
  }

  async renameChat(
    context: ActorContext,
    command: RenameChatCommand,
  ): Promise<ChatRecord> {
    const data = await this.singleRpc('chat_rename', {
      target_actor_id: context.actorId,
      target_chat_id: command.chatId,
      target_title: command.title,
      target_workspace_id: context.workspaceId,
    });
    return parseChat(data);
  }

  async deleteChat(
    context: ActorContext,
    chatId: ProductId,
  ): Promise<ChatRecord> {
    const data = await this.singleRpc('chat_delete', {
      target_actor_id: context.actorId,
      target_chat_id: chatId,
      target_workspace_id: context.workspaceId,
    });
    return parseChat(data);
  }

  async readChat(
    context: ActorContext,
    chatId: ProductId,
  ): Promise<ChatRecord> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_read', {
      target_actor_id: context.actorId,
      target_chat_id: chatId,
      target_workspace_id: context.workspaceId,
    });
    if (error) throw mapRepositoryError(error);
    if (!data || data.length !== 1) throw notFoundError();
    return parseChat(data[0]);
  }

  async listChats(
    context: ActorContext,
    query: ListChatsQuery,
  ): Promise<ChatPage> {
    const client = createSupabaseAdminClient();

    if (query.query && query.query.trim().length > 0) {
      const sanitized = query.query.trim().replace(/[%_\\]/g, '\\$&');
      let queryBuilder = client
        .from('chats')
        .select('*')
        .eq('workspace_id', context.workspaceId)
        .is('deleted_at', null);

      if (!query.includeArchived) {
        queryBuilder = queryBuilder.is('archived_at', null);
      }

      const { data, error } = await queryBuilder
        .ilike('title', `%${sanitized}%`)
        .order('updated_at', { ascending: false })
        .limit(query.limit);

      if (error || !data) throw mapRepositoryError(error);
      const items = parseChats(data);
      return {
        items,
        nextCursor: null,
      };
    }

    const { data, error } = await client.rpc('chat_list', {
      target_actor_id: context.actorId,
      target_cursor_id: query.cursor?.id ?? null,
      target_cursor_updated_at: query.cursor?.updatedAt ?? null,
      target_include_archived: query.includeArchived,
      target_limit: query.limit + 1,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = parseChats(data);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        hasNextPage && last ? { id: last.id, updatedAt: last.updatedAt } : null,
    };
  }

  async appendMessage(
    context: ActorContext,
    command: AppendMessageCommand,
  ): Promise<MessageRecord> {
    const client = createSupabaseAdminClient();
    const payload = {
      proposed_message_id: command.messageId,
      target_actor_id: context.actorId,
      target_attachment_descriptors: command.attachmentDescriptors as Json,
      target_chat_id: command.chatId,
      target_content: command.content,
      target_model_id: command.modelId ?? null,
      target_role: command.role,
      target_source_descriptors: command.sourceDescriptors as Json,
      target_workspace_id: context.workspaceId,
    };

    let response: {
      data: unknown;
      error: { code?: string; details?: string; hint?: string; message?: string } | null;
    } = await client.rpc('chat_append_message', payload);

    // If the database has not yet been migrated to include `target_model_id` (PGRST202 schema cache mismatch),
    // gracefully fall back to the 8-parameter overload so the app continues working with zero errors.
    if (
      response.error &&
      (response.error.code === 'PGRST202' ||
        response.error.message?.includes('target_model_id'))
    ) {
      const { target_model_id: _, ...legacyPayload } = payload;
      response = await client.rpc('chat_append_message', legacyPayload as any);
    }

    if (response.error) {
      console.error('RPC chat_append_message error:', response.error);
      throw mapRepositoryError(response.error);
    }

    const data = Array.isArray(response.data) ? response.data[0] : response.data;
    if (!data) {
      console.error('RPC chat_append_message returned empty data:', response);
      throw mapRepositoryError(null);
    }

    const message = parseMessage(data);
    await bindChatAttachments(
      context,
      command.chatId,
      command.messageId,
      command.attachmentDescriptors,
    );
    return message;
  }

  async listMessages(
    context: ActorContext,
    query: ListMessagesQuery,
  ): Promise<MessagePage> {
    const client = createSupabaseAdminClient();
    const { data, error } = query.direction === 'forward'
      ? await client.rpc('chat_list_messages', {
          target_actor_id: context.actorId,
          target_after_position: query.afterPosition,
          target_chat_id: query.chatId,
          target_limit: query.limit + 1,
          target_workspace_id: context.workspaceId,
        })
      : await client.rpc('chat_list_messages_before', {
          target_actor_id: context.actorId,
          ...(query.beforePosition === null
            ? {}
            : { target_before_position: query.beforePosition }),
          target_chat_id: query.chatId,
          target_limit: query.limit + 1,
          target_workspace_id: context.workspaceId,
        });
    if (error || !data) throw mapRepositoryError(error);
    const records = parseMessages(data);
    const hasMore = records.length > query.limit;
    const items = hasMore
      ? query.direction === 'forward'
        ? records.slice(0, query.limit)
        : records.slice(1)
      : records;
    return {
      items,
      nextPosition:
        query.direction === 'forward' && hasMore && items.length > 0
          ? items[items.length - 1].position
          : null,
      previousPosition:
        query.direction === 'backward' && hasMore && items.length > 0
          ? items[0].position
          : null,
    };
  }

  async listExecutionMessages(
    context: ActorContext,
    runId: ProductId,
    limit: number,
  ): Promise<MessageRecord[]> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_execution_messages', {
      target_actor_id: context.actorId,
      target_limit: limit,
      target_run_id: runId,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    return parseMessages(data);
  }

  private async singleRpc<
    Name extends
      | 'chat_append_message'
      | 'chat_branch'
      | 'chat_create'
      | 'chat_delete'
      | 'chat_rename'
      | 'chat_submit'
      | 'research_submit'
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const response = await client.rpc(name, args);
    if (response.error) {
      console.error(`RPC ${name} error:`, response.error);
      throw mapRepositoryError(response.error);
    }
    const data = Array.isArray(response.data) ? response.data[0] : response.data;
    if (!data) {
      console.error(`RPC ${name} returned empty data:`, response);
      throw mapRepositoryError(null);
    }
    return data;
  }

}

export const chatMessageRepository = new SupabaseChatMessageRepository();

function parseChat(value: unknown): ChatRecord {
  try {
    const row = chatRowSchema.parse(value);
    return {
      archivedAt: row.archived_at,
      branchAtPosition: row.branch_at_position,
      createdAt: row.created_at,
      createdByActorId: row.created_by_actor_id as ProductId,
      deletedAt: row.deleted_at,
      id: row.id as ProductId,
      mode: row.mode,
      modelId: row.model_id,
      parentChatId: row.parent_chat_id as ProductId | null,
      title: row.title,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch (error) {
    console.error('Failed to parse chat row:', error, 'Received payload was:', JSON.stringify(value));
    throw unavailableError();
  }
}

function parseChats(value: unknown[]): ChatRecord[] {
  return value.map(parseChat);
}

function parseMessage(value: unknown): MessageRecord {
  try {
    const row = messageRowSchema.parse(value);
    return {
      attachmentDescriptors: row.attachment_descriptors as MessageDescriptor[],
      authorActorId: row.author_actor_id as ProductId | null,
      chatId: row.chat_id as ProductId,
      completedAt: row.completed_at,
      content: row.content,
      createdAt: row.created_at,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      id: row.id as ProductId,
      modelId: row.model_id ?? null,
      position: row.position,
      role: row.role,
      sourceDescriptors: row.source_descriptors as MessageDescriptor[],
      status: row.status,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch (error) {
    console.error('Failed to parse message row:', error, 'Received payload was:', JSON.stringify(value));
    throw unavailableError();
  }
}


function parseMessages(value: unknown[]): MessageRecord[] {
  return value.map(parseMessage);
}

function parseSubmissionReceipt(value: unknown): ChatSubmissionReceipt {
  try {
    const row = submissionReceiptSchema.parse(value);
    return {
      createdAt: row.created_at,
      initialEventId: row.initial_event_id as ProductId,
      initialEventSequence: row.initial_event_sequence,
      outputMessageId: row.output_message_id as ProductId,
      outputMessagePosition: row.output_message_position,
      replayed: row.replayed,
      requestMessageId: row.request_message_id as ProductId,
      requestMessagePosition: row.request_message_position,
      runId: row.run_id as ProductId,
      runStatus: row.run_status,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(
  error: { code?: string; details?: string; hint?: string; message?: string } | null,
): ChatRepositoryError {
  console.error('Chat repository RPC error details:', JSON.stringify(error));
  if (error?.code === '42501') {
    return new ChatRepositoryError(
      'CHAT_FORBIDDEN',
      'Chat access is not permitted.',
      false,
    );
  }
  if (error?.code === 'P0002') return notFoundError();
  if (error?.code === '23505') {
    return new ChatRepositoryError(
      'CHAT_CONFLICT',
      'The chat command conflicts with existing state.',
      false,
    );
  }
  if (error?.code === 'P0004' || error?.code === '22023') {
    return new ChatRepositoryError(
      'CHAT_INVALID_STATE',
      error?.message || 'The chat submission state is invalid.',
      false,
    );
  }
  return unavailableError();
}


function notFoundError(): ChatRepositoryError {
  return new ChatRepositoryError(
    'CHAT_NOT_FOUND',
    'The chat was not found.',
    false,
  );
}

function unavailableError(): ChatRepositoryError {
  return new ChatRepositoryError(
    'CHAT_PERSISTENCE_UNAVAILABLE',
    'Chat persistence is unavailable.',
    true,
  );
}
