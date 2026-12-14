import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  ShareConflictError,
  ShareForbiddenError,
  ShareNotFoundError,
  SharingUnavailableError,
} from './errors';
import type { ShareableArtifactRecord } from './artifacts';
import { parseSharedChatSnapshot, type ShareableFileRecord } from './snapshot';
import {
  SHARED_CHAT_MAX_ARTIFACTS,
  type ChatShareStatus,
  type SharedChatArtifactKind,
  type SharedChatReadModel,
  type SharedChatSnapshot,
} from './types';

interface ShareRow {
  chat_id: string;
  message_ids?: string[];
  id: string;
  message_count: number;
  published_at: string;
  revoked_at: string | null;
  snapshot: unknown;
  snapshot_updated_at: string;
  snapshot_version: number;
  token: string;
  view_count: number | string;
  workspace_id: string;
}

interface ShareReadRow {
  chat_id: string;
  message_ids?: string[];
  message_count: number;
  published_at: string;
  share_id: string;
  snapshot: unknown;
  snapshot_updated_at: string;
  snapshot_version: number;
  workspace_id: string;
}

interface QueryError {
  code?: string;
  message?: string;
}

function mapError(error: QueryError): never {
  if (error.code === '42501') throw new ShareForbiddenError();
  if (error.code === 'P0002') throw new ShareNotFoundError();
  if (error.code === '23505') throw new ShareConflictError();
  console.error('chat share repository error:', error.code, error.message);
  throw new SharingUnavailableError();
}

function toStatus(row: ShareRow | null): ChatShareStatus {
  if (!row || row.revoked_at !== null) {
    return {
      messageCount: 0,
      published: false,
      publishedAt: null,
      shareId: null,
      snapshotUpdatedAt: null,
      token: null,
      viewCount: 0,
    };
  }

  return {
    messageCount: row.message_count,
    published: true,
    publishedAt: row.published_at,
    shareId: row.id,
    snapshotUpdatedAt: row.snapshot_updated_at,
    token: row.token,
    viewCount: Number(row.view_count),
  };
}

function toReadModel(row: {
  chatId: string;
  messageCount: number;
  publishedAt: string;
  shareId: string;
  snapshot: unknown;
  snapshotUpdatedAt: string;
  snapshotVersion: number;
  workspaceId: string;
  messageIds?: string[];
}): SharedChatReadModel | null {
  const snapshot = parseSharedChatSnapshot(row.snapshot);
  if (!snapshot) return null;
  return {
    chatId: row.chatId,
    messageCount: row.messageCount,
    publishedAt: row.publishedAt,
    messageIds: row.messageIds ?? [],
    shareId: row.shareId,
    snapshot,
    snapshotUpdatedAt: row.snapshotUpdatedAt,
    artifactsByMessageId: {},
    snapshotVersion: row.snapshotVersion,
    workspaceId: row.workspaceId,
  };
}

const SHAREABLE_ARTIFACT_KINDS: SharedChatArtifactKind[] = [
  'deep-research-report',
  'markdown-document',
];

function isShareableArtifactKind(value: unknown): value is SharedChatArtifactKind {
  return SHAREABLE_ARTIFACT_KINDS.includes(value as SharedChatArtifactKind);
}

function readArtifactStatus(value: unknown): ShareableArtifactRecord['status'] {
  return value === 'cancelled' || value === 'failed' || value === 'streaming'
    ? value
    : 'complete';
}

function asMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function readArtifactSources(metadata: unknown): Record<string, unknown>[] {
  if (!metadata || typeof metadata !== 'object') return [];
  const sources = (metadata as { sources?: unknown }).sources;
  if (!Array.isArray(sources)) return [];
  return sources.filter(
    (source): source is Record<string, unknown> =>
      Boolean(source) && typeof source === 'object',
  );
}

export interface PublishShareInput {
  chatId: ProductId;
  messageCount: number;
  messageIds: string[];
  shareId: ProductId;
  snapshot: SharedChatSnapshot;
  token: string;
}

export interface RefreshShareInput {
  chatId: ProductId;
  messageCount: number;
  messageIds: string[];
  snapshot: SharedChatSnapshot;
}

export interface ForkSharedChatInput {
  chatId: ProductId;
  messageIds: ProductId[];
  modelId: string;
  title: string;
  token: string;
}

/**
 * Every share read and write runs through the service role and the SQL
 * functions that re-check membership, so the browser never reaches these tables
 * directly and the public read path cannot be widened by an RLS mistake.
 */
export class ChatShareRepository {
  async publish(context: ActorContext, input: PublishShareInput): Promise<ChatShareStatus> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_publish', {
      proposed_share_id: input.shareId,
      target_actor_id: context.actorId,
      target_chat_id: input.chatId,
      target_message_count: input.messageCount,
      target_message_ids: input.messageIds,
      target_snapshot: input.snapshot as never,
      target_token: input.token,
      target_workspace_id: context.workspaceId,
    });

    if (error) mapError(error);
    const row = Array.isArray(data) ? (data[0] as ShareRow | undefined) : undefined;
    if (!row) throw new SharingUnavailableError();
    return toStatus(row);
  }

  async refresh(context: ActorContext, input: RefreshShareInput): Promise<ChatShareStatus> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_share_refresh', {
      target_actor_id: context.actorId,
      target_chat_id: input.chatId,
      target_message_count: input.messageCount,
      target_message_ids: input.messageIds,
      target_snapshot: input.snapshot as never,
      target_workspace_id: context.workspaceId,
    });

    if (error) mapError(error);
    const row = Array.isArray(data) ? (data[0] as ShareRow | undefined) : undefined;
    if (!row) throw new ShareNotFoundError();
    return toStatus(row);
  }

  async unpublish(context: ActorContext, chatId: ProductId): Promise<ChatShareStatus> {
    const client = createSupabaseAdminClient();
    const { error } = await client.rpc('chat_unpublish', {
      target_actor_id: context.actorId,
      target_chat_id: chatId,
      target_workspace_id: context.workspaceId,
    });

    if (error) mapError(error);
    return toStatus(null);
  }

  async readStatus(context: ActorContext, chatId: ProductId): Promise<ChatShareStatus> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_shares')
      .select('*')
      .eq('workspace_id', context.workspaceId)
      .eq('chat_id', chatId)
      .is('revoked_at', null)
      .maybeSingle();

    if (error) mapError(error);
    return toStatus((data as ShareRow | null) ?? null);
  }

  /** The anonymous read used by the public page; counts the view. */
  async readByToken(token: string): Promise<SharedChatReadModel | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_share_read', {
      target_token: token,
    });

    if (error) mapError(error);
    const row = Array.isArray(data) ? (data[0] as ShareReadRow | undefined) : undefined;
    if (!row) return null;
    return toReadModel({
      chatId: row.chat_id,
      messageCount: row.message_count,
      publishedAt: row.published_at,
      shareId: row.share_id,
      snapshot: row.snapshot,
      snapshotUpdatedAt: row.snapshot_updated_at,
      messageIds: Array.isArray(row.message_ids) ? row.message_ids : [],
      snapshotVersion: row.snapshot_version,
      workspaceId: row.workspace_id,
    });
  }

  /** The fork path reads without counting a view, then copies the messages. */
  async findByToken(token: string): Promise<SharedChatReadModel | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_shares')
      .select('*')
      .eq('token', token)
      .is('revoked_at', null)
      .maybeSingle();

    if (error) mapError(error);
    if (!data) return null;

    const row = data as ShareRow;
    const { data: chatRow, error: chatError } = await client
      .from('chats')
      .select('deleted_at, published_at')
      .eq('workspace_id', row.workspace_id)
      .eq('id', row.chat_id)
      .maybeSingle();

    if (chatError) mapError(chatError);
    const chat = chatRow as { deleted_at: string | null; published_at: string | null } | null;
    if (!chat || chat.deleted_at !== null || chat.published_at === null) return null;

    return toReadModel({
      chatId: row.chat_id,
      messageCount: row.message_count,
      messageIds: Array.isArray(row.message_ids) ? row.message_ids : [],
      publishedAt: row.published_at,
      shareId: row.id,
      snapshot: row.snapshot,
      snapshotUpdatedAt: row.snapshot_updated_at,
      snapshotVersion: row.snapshot_version,
      workspaceId: row.workspace_id,
    });
  }

  /**
   * The documents a published conversation may show. Rows are read with the
   * admin client because the reader is anonymous and the share is the
   * authorization; the snapshot bounds the read in three ways, so a page can
   * never grow a document after it was published: the row must belong to the
   * shared chat, must be one a frozen turn pointed at (or wrote), and must have
   * existed when that snapshot was captured.
   */
  async readShareableArtifacts(input: {
    artifactIds: string[];
    capturedAt: string;
    chatId: ProductId;
    messageIds: string[];
  }): Promise<ShareableArtifactRecord[]> {
    const matches: string[] = [];
    if (input.artifactIds.length > 0) {
      matches.push(`id.in.(${input.artifactIds.join(',')})`);
    }
    if (input.messageIds.length > 0) {
      matches.push(`source_message_id.in.(${input.messageIds.join(',')})`);
    }
    if (matches.length === 0) return [];

    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('artifacts')
      .select('id, title, kind, status, metadata, current_version, source_message_id, created_at')
      .eq('chat_id', input.chatId)
      .is('deleted_at', null)
      .lte('created_at', input.capturedAt)
      .or(matches.join(','))
      .limit(SHARED_CHAT_MAX_ARTIFACTS);

    if (error) mapError(error);
    const artifacts = (data ?? []).filter(row => isShareableArtifactKind(row.kind));
    if (artifacts.length === 0) return [];

    const { data: versionRows, error: versionError } = await client
      .from('artifact_versions')
      .select('artifact_id, version, content, content_format, metadata')
      .in('artifact_id', artifacts.map(row => String(row.id)));

    if (versionError) mapError(versionError);

    const currentVersions = new Map<
      string,
      { content: string; contentFormat: string; metadata: unknown }
    >();
    for (const row of versionRows ?? []) {
      currentVersions.set(`${row.artifact_id}:${row.version}`, {
        content: String(row.content ?? ''),
        contentFormat: String(row.content_format ?? 'markdown'),
        metadata: row.metadata,
      });
    }

    return artifacts
      .map(row => {
        const current = currentVersions.get(`${row.id}:${row.current_version}`);
        if (!current) return null;
        return {
          artifactMetadata: asMetadata(row.metadata),
          id: String(row.id),
          kind: row.kind as SharedChatArtifactKind,
          markdown: current.content,
          sourceMessageId: row.source_message_id ? String(row.source_message_id) : null,
          sources: readArtifactSources(current.metadata),
          status: readArtifactStatus(row.status),
          title: String(row.title || 'Document'),
          versionMetadata: asMetadata(current.metadata),
        } satisfies ShareableArtifactRecord;
      })
      .filter((record): record is ShareableArtifactRecord => record !== null);
  }

  /** Files attached to a chat, ready to be frozen into a snapshot. */
  async listChatFiles(chatId: ProductId): Promise<ShareableFileRecord[]> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('file_objects')
      .select('id, message_id, original_filename, mime_type, declared_byte_size, verified_byte_size')
      .eq('chat_id', chatId)
      .eq('status', 'ready')
      .is('deleted_at', null);

    if (error) mapError(error);
    return (data ?? [])
      .filter(row => Boolean(row.message_id))
      .map(row => ({
        fileId: String(row.id),
        messageId: String(row.message_id),
        mimeType: String(row.mime_type || 'application/octet-stream'),
        name: String(row.original_filename || 'file'),
        size: Number(row.verified_byte_size ?? row.declared_byte_size ?? 0),
      }));
  }

  /** A single file inside a share, resolved through the snapshot allowlist. */
  async readSharedFile(
    shareChatId: ProductId,
    fileId: string,
  ): Promise<{ name: string; mimeType: string; storageObjectKey: string } | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('file_objects')
      .select('original_filename, mime_type, storage_object_key')
      .eq('id', fileId)
      .eq('chat_id', shareChatId)
      .eq('status', 'ready')
      .is('deleted_at', null)
      .maybeSingle();

    if (error) mapError(error);
    if (!data) return null;
    return {
      mimeType: String(data.mime_type || 'application/octet-stream'),
      name: String(data.original_filename || 'file'),
      storageObjectKey: String(data.storage_object_key),
    };
  }

  /** The chat this reader already forked from a share, if any. */
  async findExistingFork(
    context: ActorContext,
    shareId: string,
  ): Promise<ProductId | null> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('chat_forks')
      .select('fork_chat_id')
      .eq('fork_workspace_id', context.workspaceId)
      .eq('forked_by_actor_id', context.actorId)
      .eq('source_share_id', shareId)
      .maybeSingle();

    if (error) mapError(error);
    if (!data) return null;
    return String((data as { fork_chat_id: string }).fork_chat_id) as ProductId;
  }

  /** Source messages, ordered the way the fork RPC will copy them. */
  async listSourceMessages(
    workspaceId: ProductId,
    chatId: ProductId,
    messageIds: string[],
  ): Promise<{ id: string; position: number }[]> {
    if (messageIds.length === 0) return [];
    const client = createSupabaseAdminClient();
    const { data, error } = await client
      .from('messages')
      .select('id, position')
      .eq('workspace_id', workspaceId)
      .eq('chat_id', chatId)
      .in('id', messageIds)
      .order('position', { ascending: true });

    if (error) mapError(error);
    return (data ?? []).map(row => ({
      id: String(row.id),
      position: Number(row.position),
    }));
  }

  async fork(context: ActorContext, input: ForkSharedChatInput): Promise<ProductId> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('chat_fork_from_share', {
      proposed_chat_id: input.chatId,
      proposed_message_ids: input.messageIds,
      target_actor_id: context.actorId,
      target_model_id: input.modelId,
      target_title: input.title,
      target_token: input.token,
      target_workspace_id: context.workspaceId,
    });

    if (error) mapError(error);
    const row = Array.isArray(data) ? (data[0] as { id?: string } | undefined) : undefined;
    if (!row?.id) throw new SharingUnavailableError();
    return row.id as ProductId;
  }
}

export const chatShareRepository = new ChatShareRepository();
