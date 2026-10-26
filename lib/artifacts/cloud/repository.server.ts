import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  ArtifactRepositoryError,
  type CloudArtifactRepository,
} from './repository';
import type {
  AddArtifactVersionCommand,
  ArtifactMetadata,
  ArtifactPage,
  ArtifactVersionPage,
  CloudArtifactBundle,
  CloudArtifactRecord,
  CloudArtifactVersionRecord,
  CreateArtifactCommand,
  ListArtifactsQuery,
  ListArtifactVersionsQuery,
} from './types';

const metadataSchema = z.record(z.string(), z.unknown());
const artifactStatusSchema = z.enum([
  'streaming', 'complete', 'failed', 'cancelled',
]);
const artifactRowSchema = z.object({
  chat_id: z.string().uuid(),
  created_at: z.string(),
  current_version: z.number().int().positive(),
  deleted_at: z.string().nullable(),
  id: z.string().uuid(),
  kind: z.enum(['deep-research-report', 'markdown-document']),
  metadata: metadataSchema,
  owner_actor_id: z.string().uuid(),
  source_message_id: z.string().uuid().nullable(),
  source_run_id: z.string().uuid().nullable(),
  status: artifactStatusSchema,
  title: z.string(),
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});
const bundleRowSchema = z.object({
  artifact_chat_id: z.string().uuid(),
  artifact_created_at: z.string(),
  artifact_current_version: z.number().int().positive(),
  artifact_deleted_at: z.string().nullable(),
  artifact_id: z.string().uuid(),
  artifact_kind: z.enum(['deep-research-report', 'markdown-document']),
  artifact_metadata: metadataSchema,
  artifact_owner_actor_id: z.string().uuid(),
  artifact_source_message_id: z.string().uuid().nullable(),
  artifact_source_run_id: z.string().uuid().nullable(),
  artifact_status: artifactStatusSchema,
  artifact_title: z.string(),
  artifact_updated_at: z.string(),
  version_artifact_id: z.string().uuid(),
  version_content: z.string(),
  version_content_format: z.string(),
  version_created_at: z.string(),
  version_created_by_actor_id: z.string().uuid(),
  version_id: z.string().uuid(),
  version_metadata: metadataSchema,
  version_number: z.number().int().positive(),
  version_source_run_id: z.string().uuid().nullable(),
  workspace_id: z.string().uuid(),
});
const versionSummarySchema = z.object({
  content_format: z.string(),
  created_at: z.string(),
  created_by_actor_id: z.string().uuid(),
  id: z.string().uuid(),
  metadata: metadataSchema,
  source_run_id: z.string().uuid().nullable(),
  version: z.number().int().positive(),
});

export class SupabaseCloudArtifactRepository implements CloudArtifactRepository {
  async create(
    context: ActorContext,
    command: CreateArtifactCommand,
  ): Promise<CloudArtifactBundle> {
    const data = await this.singleRpc('artifact_create', {
      proposed_artifact_id: command.artifactId,
      proposed_version_id: command.versionId,
      target_actor_id: context.actorId,
      target_artifact_metadata: command.artifactMetadata as Json,
      target_chat_id: command.chatId,
      target_content: command.content,
      target_content_format: command.contentFormat,
      target_idempotency_key: command.idempotencyKey,
      target_kind: command.kind,
      target_request_hash: command.requestHash,
      target_source_message_id: command.sourceMessageId,
      target_source_run_id: command.sourceRunId,
      target_status: command.status,
      target_title: command.title,
      target_version_metadata: command.versionMetadata as Json,
      target_workspace_id: context.workspaceId,
    });
    return parseBundle(data);
  }

  async addVersion(
    context: ActorContext,
    command: AddArtifactVersionCommand,
  ): Promise<CloudArtifactBundle> {
    const data = await this.singleRpc('artifact_add_version', {
      proposed_version_id: command.versionId,
      target_actor_id: context.actorId,
      target_artifact_id: command.artifactId,
      target_artifact_metadata: command.artifactMetadata as Json,
      target_content: command.content,
      target_content_format: command.contentFormat,
      target_idempotency_key: command.idempotencyKey,
      target_request_hash: command.requestHash,
      target_source_run_id: command.sourceRunId,
      target_status: command.status,
      target_title: command.title,
      target_version_metadata: command.versionMetadata as Json,
      target_workspace_id: context.workspaceId,
    });
    return parseBundle(data);
  }

  async read(
    context: ActorContext,
    artifactId: ProductId,
  ): Promise<CloudArtifactBundle> {
    const data = await this.singleRpc('artifact_read', {
      target_actor_id: context.actorId,
      target_artifact_id: artifactId,
      target_workspace_id: context.workspaceId,
    });
    return parseBundle(data);
  }

  async readVersion(
    context: ActorContext,
    artifactId: ProductId,
    version: number,
  ): Promise<CloudArtifactBundle> {
    const data = await this.singleRpc('artifact_read_version', {
      target_actor_id: context.actorId,
      target_artifact_id: artifactId,
      target_version: version,
      target_workspace_id: context.workspaceId,
    });
    return parseBundle(data);
  }

  async list(
    context: ActorContext,
    query: ListArtifactsQuery,
  ): Promise<ArtifactPage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('artifact_list', {
      target_actor_id: context.actorId,
      target_chat_id: query.chatId,
      target_cursor_id: query.cursor?.id ?? null,
      target_cursor_updated_at: query.cursor?.updatedAt ?? null,
      target_limit: query.limit + 1,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map(parseArtifact);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        hasNextPage && last ? { id: last.id, updatedAt: last.updatedAt } : null,
    };
  }

  async listVersions(
    context: ActorContext,
    query: ListArtifactVersionsQuery,
  ): Promise<ArtifactVersionPage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('artifact_list_versions', {
      target_actor_id: context.actorId,
      target_artifact_id: query.artifactId,
      target_before_version: query.beforeVersion,
      target_limit: query.limit + 1,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map((value) => {
      try {
        const row = versionSummarySchema.parse(value);
        return {
          contentFormat: row.content_format,
          createdAt: row.created_at,
          createdByActorId: row.created_by_actor_id as ProductId,
          id: row.id as ProductId,
          metadata: row.metadata as ArtifactMetadata,
          sourceRunId: row.source_run_id as ProductId | null,
          version: row.version,
        };
      } catch {
        throw unavailableError();
      }
    });
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    return {
      items,
      nextVersion:
        hasNextPage && items.length > 0 ? items[items.length - 1].version : null,
    };
  }

  private async singleRpc<
    Name extends
      | 'artifact_add_version'
      | 'artifact_create'
      | 'artifact_read'
      | 'artifact_read_version'
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args).single();
    if (error || !data) throw mapRepositoryError(error);
    return data;
  }
}

export const cloudArtifactRepository = new SupabaseCloudArtifactRepository();

function parseArtifact(value: unknown): CloudArtifactRecord {
  try {
    const row = artifactRowSchema.parse(value);
    return {
      chatId: row.chat_id as ProductId,
      createdAt: row.created_at,
      currentVersion: row.current_version,
      deletedAt: row.deleted_at,
      id: row.id as ProductId,
      kind: row.kind,
      metadata: row.metadata as ArtifactMetadata,
      ownerActorId: row.owner_actor_id as ProductId,
      sourceMessageId: row.source_message_id as ProductId | null,
      sourceRunId: row.source_run_id as ProductId | null,
      status: row.status,
      title: row.title,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function parseBundle(value: unknown): CloudArtifactBundle {
  try {
    const row = bundleRowSchema.parse(value);
    const artifact: CloudArtifactRecord = {
      chatId: row.artifact_chat_id as ProductId,
      createdAt: row.artifact_created_at,
      currentVersion: row.artifact_current_version,
      deletedAt: row.artifact_deleted_at,
      id: row.artifact_id as ProductId,
      kind: row.artifact_kind,
      metadata: row.artifact_metadata as ArtifactMetadata,
      ownerActorId: row.artifact_owner_actor_id as ProductId,
      sourceMessageId: row.artifact_source_message_id as ProductId | null,
      sourceRunId: row.artifact_source_run_id as ProductId | null,
      status: row.artifact_status,
      title: row.artifact_title,
      updatedAt: row.artifact_updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
    const version: CloudArtifactVersionRecord = {
      artifactId: row.version_artifact_id as ProductId,
      content: row.version_content,
      contentFormat: row.version_content_format,
      createdAt: row.version_created_at,
      createdByActorId: row.version_created_by_actor_id as ProductId,
      id: row.version_id as ProductId,
      metadata: row.version_metadata as ArtifactMetadata,
      sourceRunId: row.version_source_run_id as ProductId | null,
      version: row.version_number,
      workspaceId: row.workspace_id as ProductId,
    };
    return { artifact, version };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(
  error: { code?: string } | null,
): ArtifactRepositoryError {
  if (error?.code === '42501') {
    return new ArtifactRepositoryError(
      'ARTIFACT_FORBIDDEN', 'Artifact mutation is not permitted.', false,
    );
  }
  if (error?.code === 'P0002') {
    return new ArtifactRepositoryError(
      'ARTIFACT_NOT_FOUND', 'The artifact was not found.', false,
    );
  }
  if (error?.code === 'P0004') {
    return new ArtifactRepositoryError(
      'ARTIFACT_INVALID_STATE', 'The artifact state is invalid.', false,
    );
  }
  if (error?.code === '23505') {
    return new ArtifactRepositoryError(
      'ARTIFACT_CONFLICT', 'The artifact command conflicts with existing state.', false,
    );
  }
  return unavailableError();
}

function unavailableError(): ArtifactRepositoryError {
  return new ArtifactRepositoryError(
    'ARTIFACT_PERSISTENCE_UNAVAILABLE',
    'Artifact persistence is unavailable.',
    true,
  );
}
