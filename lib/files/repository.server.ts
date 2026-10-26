import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  FileRepositoryError,
  type CloudFileRepository,
} from './repository';
import type {
  CloudFileRecord,
  FileMetadata,
  FilePage,
  ListFilesQuery,
  ReserveFileCommand,
  StoredFileInspection,
} from './types';

const fileRowSchema = z.object({
  chat_id: z.string().uuid().nullable(),
  checksum_sha256: z.string().nullable(),
  created_at: z.string(),
  declared_byte_size: z.number().int().nonnegative(),
  deleted_at: z.string().nullable(),
  expires_at: z.string(),
  id: z.string().uuid(),
  message_id: z.string().uuid().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  mime_type: z.string(),
  original_filename: z.string(),
  purpose: z.enum([
    'artifact-export', 'chat-attachment', 'generated-file', 'library-document',
  ]),
  ready_at: z.string().nullable(),
  status: z.enum([
    'pending', 'uploading', 'validating', 'ready',
    'failed', 'rejected', 'expired', 'deleted',
  ]),
  storage_bucket: z.string(),
  storage_object_key: z.string(),
  updated_at: z.string(),
  uploaded_by_actor_id: z.string().uuid(),
  verified_byte_size: z.number().int().nonnegative().nullable(),
  workspace_id: z.string().uuid(),
});

export class SupabaseCloudFileRepository implements CloudFileRepository {
  async beginValidation(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_begin_validation', {
      target_actor_id: context.actorId,
      target_file_id: fileId,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async beginUpload(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_begin_upload', {
      target_actor_id: context.actorId,
      target_file_id: fileId,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async completeValidation(
    context: ActorContext,
    fileId: ProductId,
    inspection: StoredFileInspection,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_complete_validation', {
      target_actor_id: context.actorId,
      target_checksum_sha256: inspection.checksumSha256,
      target_file_id: fileId,
      target_mime_type: inspection.mimeType,
      target_verified_byte_size: inspection.byteSize,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async reserve(
    context: ActorContext,
    command: ReserveFileCommand,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_reserve', {
      proposed_file_id: command.fileId,
      target_actor_id: context.actorId,
      target_chat_id: command.chatId,
      target_declared_byte_size: command.declaredByteSize,
      target_idempotency_key: command.idempotencyKey,
      target_message_id: command.messageId,
      target_metadata: command.metadata as Json,
      target_mime_type: command.mimeType,
      target_original_filename: command.originalFilename,
      target_purpose: command.purpose,
      target_request_hash: command.requestHash,
      target_storage_bucket: command.storageBucket,
      target_storage_object_key: command.storageObjectKey,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async markDeleted(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_mark_deleted', {
      target_actor_id: context.actorId,
      target_file_id: fileId,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async rejectValidation(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_reject_validation', {
      target_actor_id: context.actorId,
      target_file_id: fileId,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async read(
    context: ActorContext,
    fileId: ProductId,
  ): Promise<CloudFileRecord> {
    const data = await this.singleRpc('file_read', {
      target_actor_id: context.actorId,
      target_file_id: fileId,
      target_workspace_id: context.workspaceId,
    });
    return parseFile(data);
  }

  async list(
    context: ActorContext,
    query: ListFilesQuery,
  ): Promise<FilePage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('file_list', {
      target_actor_id: context.actorId,
      target_chat_id: query.chatId,
      target_cursor_created_at: query.cursor?.createdAt ?? null,
      target_cursor_id: query.cursor?.id ?? null,
      target_limit: query.limit + 1,
      target_purpose: query.purpose,
      target_status: query.status,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map(parseFile);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasNextPage && last
        ? { createdAt: last.createdAt, id: last.id }
        : null,
    };
  }

  private async singleRpc<Name extends
    | 'file_begin_upload'
    | 'file_begin_validation'
    | 'file_complete_validation'
    | 'file_mark_deleted'
    | 'file_read'
    | 'file_reject_validation'
    | 'file_reserve'>(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args).single();
    if (error || !data) throw mapRepositoryError(error);
    return data;
  }
}

export const cloudFileRepository = new SupabaseCloudFileRepository();

function parseFile(value: unknown): CloudFileRecord {
  try {
    const row = fileRowSchema.parse(value);
    return {
      chatId: row.chat_id as ProductId | null,
      checksumSha256: row.checksum_sha256,
      createdAt: row.created_at,
      declaredByteSize: row.declared_byte_size,
      deletedAt: row.deleted_at,
      expiresAt: row.expires_at,
      id: row.id as ProductId,
      messageId: row.message_id as ProductId | null,
      metadata: row.metadata as FileMetadata,
      mimeType: row.mime_type,
      originalFilename: row.original_filename,
      purpose: row.purpose,
      readyAt: row.ready_at,
      status: row.status,
      storageBucket: row.storage_bucket,
      storageObjectKey: row.storage_object_key,
      updatedAt: row.updated_at,
      uploadedByActorId: row.uploaded_by_actor_id as ProductId,
      verifiedByteSize: row.verified_byte_size,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(
  error: { code?: string } | null,
): FileRepositoryError {
  if (error?.code === '42501') {
    return new FileRepositoryError(
      'FILE_FORBIDDEN', 'File access is not permitted.', false,
    );
  }
  if (error?.code === 'P0002') {
    return new FileRepositoryError(
      'FILE_NOT_FOUND', 'The file metadata was not found.', false,
    );
  }
  if (error?.code === '23505' || error?.code === 'P0003') {
    return new FileRepositoryError(
      'FILE_CONFLICT', 'The file command conflicts with existing state.', false,
    );
  }
  if (error?.code === 'P0001') {
    return new FileRepositoryError(
      'FILE_INVALID_STATE',
      'The file is not available for upload.',
      false,
    );
  }
  return unavailableError();
}

function unavailableError(): FileRepositoryError {
  return new FileRepositoryError(
    'FILE_PERSISTENCE_UNAVAILABLE',
    'File metadata persistence is unavailable.',
    true,
  );
}
