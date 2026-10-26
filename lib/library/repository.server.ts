import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  LibraryRepositoryError,
  type CloudLibraryRepository,
} from './repository';
import type {
  CloudLibraryEntry,
  CreateLibraryEntryCommand,
  LibraryMetadata,
  LibraryPage,
  ListLibraryEntriesQuery,
} from './types';

const libraryRowSchema = z.object({
  artifact_id: z.string().uuid().nullable(),
  created_at: z.string(),
  created_by_actor_id: z.string().uuid(),
  deleted_at: z.string().nullable(),
  display_name: z.string(),
  file_id: z.string().uuid().nullable(),
  id: z.string().uuid(),
  metadata: z.record(z.string(), z.unknown()),
  source_type: z.enum(['artifact', 'file']),
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});

export class SupabaseCloudLibraryRepository implements CloudLibraryRepository {
  async create(context: ActorContext, command: CreateLibraryEntryCommand) {
    const data = await this.singleRpc('library_entry_create', {
      proposed_entry_id: command.entryId,
      target_actor_id: context.actorId,
      target_artifact_id: command.artifactId,
      target_display_name: command.displayName,
      target_file_id: command.fileId,
      target_idempotency_key: command.idempotencyKey,
      target_metadata: command.metadata as Json,
      target_request_hash: command.requestHash,
      target_source_type: command.sourceType,
      target_workspace_id: context.workspaceId,
    });
    return parseLibraryEntry(data);
  }

  async read(context: ActorContext, entryId: ProductId) {
    const data = await this.singleRpc('library_entry_read', {
      target_actor_id: context.actorId,
      target_entry_id: entryId,
      target_workspace_id: context.workspaceId,
    });
    return parseLibraryEntry(data);
  }

  async markDeleted(context: ActorContext, entryId: ProductId) {
    const data = await this.singleRpc('library_entry_delete', {
      target_actor_id: context.actorId,
      target_entry_id: entryId,
      target_workspace_id: context.workspaceId,
    });
    return parseLibraryEntry(data);
  }

  async list(
    context: ActorContext,
    query: ListLibraryEntriesQuery,
  ): Promise<LibraryPage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('library_entry_list', {
      target_actor_id: context.actorId,
      target_cursor_id: query.cursor?.id ?? null,
      target_cursor_updated_at: query.cursor?.updatedAt ?? null,
      target_limit: query.limit + 1,
      target_source_type: query.sourceType,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map(parseLibraryEntry);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasNextPage && last
        ? { id: last.id, updatedAt: last.updatedAt }
        : null,
    };
  }

  private async singleRpc<Name extends
    | 'library_entry_create'
    | 'library_entry_delete'
    | 'library_entry_read'>(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args).single();
    if (error || !data) throw mapRepositoryError(error);
    return data;
  }
}

export const cloudLibraryRepository = new SupabaseCloudLibraryRepository();

function parseLibraryEntry(value: unknown): CloudLibraryEntry {
  try {
    const row = libraryRowSchema.parse(value);
    return {
      artifactId: row.artifact_id as ProductId | null,
      createdAt: row.created_at,
      createdByActorId: row.created_by_actor_id as ProductId,
      deletedAt: row.deleted_at,
      displayName: row.display_name,
      fileId: row.file_id as ProductId | null,
      id: row.id as ProductId,
      metadata: row.metadata as LibraryMetadata,
      sourceType: row.source_type,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(error: { code?: string } | null) {
  if (error?.code === '42501') {
    return new LibraryRepositoryError(
      'LIBRARY_FORBIDDEN', 'Library access is not permitted.', false,
    );
  }
  if (error?.code === 'P0002') {
    return new LibraryRepositoryError(
      'LIBRARY_NOT_FOUND', 'The library entry was not found.', false,
    );
  }
  if (error?.code === 'P0004') {
    return new LibraryRepositoryError(
      'LIBRARY_INVALID_STATE', 'The library source is not available.', false,
    );
  }
  if (error?.code === '23505' || error?.code === 'P0003') {
    return new LibraryRepositoryError(
      'LIBRARY_CONFLICT', 'The library command conflicts with existing state.', false,
    );
  }
  return unavailableError();
}

function unavailableError() {
  return new LibraryRepositoryError(
    'LIBRARY_PERSISTENCE_UNAVAILABLE',
    'Library persistence is unavailable.',
    true,
  );
}
