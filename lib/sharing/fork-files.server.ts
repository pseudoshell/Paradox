import 'server-only';

import { createHash } from 'node:crypto';
import type { ActorContext } from '@/lib/auth/context';
import { createProductId, type ProductId } from '@/lib/cloud/ids';
import { PRIVATE_FILE_BUCKET } from '@/lib/files/storage';
import type { Json } from '@/lib/supabase/database.types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * Byte copies happen inside storage rather than through this process, so the
 * caps bound how many objects one fork touches, not how much the function
 * holds. They sit at the storage ceiling so a shared screenshot or a generated
 * clip still arrives instead of silently thinning out on the way.
 */
const MAX_FILES_PER_FORK = 60;
const MAX_BYTES_PER_FORK = 200 * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES = 20 * 1024 * 1024;
const FILE_ROW_TTL_MS = 24 * 60 * 60 * 1000;

interface SourceFileRow {
  checksum_sha256: string | null;
  declared_byte_size: number;
  id: string;
  message_id: string | null;
  mime_type: string;
  original_filename: string;
  purpose: string;
  storage_object_key: string;
  verified_byte_size: number | null;
}

interface ForkFileInput {
  context: ActorContext;
  /** Source message id → message id in the fork. */
  messageIdMap: Map<string, string>;
  sourceChatId: ProductId;
  sourceMessageIds: string[];
  sourceWorkspaceId: ProductId;
  targetChatId: ProductId;
}

export interface ForkFileResult {
  copied: number;
  skipped: number;
}

/**
 * Brings a shared chat's media along when a reader continues it.
 *
 * The bytes are copied into the reader's own workspace prefix and a fresh
 * `file_objects` row is written against the forked message, so the copy is
 * genuinely theirs: deleting the original chat cannot take it away, and the
 * existing media route authorizes it through their membership. Failures are
 * logged and skipped rather than failing the fork — a chat without one file is
 * still a usable copy.
 */
export async function copySharedFilesIntoFork(input: ForkFileInput): Promise<ForkFileResult> {
  if (input.sourceMessageIds.length === 0) return { copied: 0, skipped: 0 };

  const client = createSupabaseAdminClient();
  const { data, error } = await client
    .from('file_objects')
    .select(
      'id, message_id, purpose, storage_object_key, original_filename, mime_type, declared_byte_size, verified_byte_size, checksum_sha256',
    )
    .eq('workspace_id', input.sourceWorkspaceId)
    .eq('chat_id', input.sourceChatId)
    .eq('status', 'ready')
    .in('message_id', input.sourceMessageIds)
    .is('deleted_at', null);

  if (error) {
    console.error('[share] fork could not list source files:', error.message);
    return { copied: 0, skipped: 0 };
  }

  const sources = (data ?? []).filter(
    (row): row is SourceFileRow => Boolean(row.message_id) && Boolean(row.storage_object_key),
  );

  const descriptorsByMessage = new Map<string, Json[]>();
  let copied = 0;
  let skipped = 0;
  let totalBytes = 0;

  for (const file of sources.slice(0, MAX_FILES_PER_FORK)) {
    const targetMessageId = file.message_id ? input.messageIdMap.get(file.message_id) : undefined;
    if (!targetMessageId) {
      skipped += 1;
      continue;
    }

    const bytes = Number(file.verified_byte_size ?? file.declared_byte_size ?? 0);
    if (bytes > MAX_SINGLE_FILE_BYTES || totalBytes + bytes > MAX_BYTES_PER_FORK) {
      skipped += 1;
      console.warn(
        '[share] fork skipped a file over the copy limit',
        file.original_filename,
        bytes,
      );
      continue;
    }

    try {
      const copiedFile = await copyOneFile({
        context: input.context,
        file,
        targetChatId: input.targetChatId,
        targetMessageId,
      });
      totalBytes += bytes;
      copied += 1;

      const bucket = descriptorsByMessage.get(targetMessageId) ?? [];
      bucket.push(copiedFile as unknown as Json);
      descriptorsByMessage.set(targetMessageId, bucket);
    } catch (cause) {
      skipped += 1;
      console.error(
        '[share] fork could not copy file',
        file.original_filename,
        cause instanceof Error ? cause.message : cause,
      );
    }
  }

  for (const entry of Array.from(descriptorsByMessage.entries())) {
    const [messageId, descriptors] = entry;
    const { data: existing, error: readError } = await client
      .from('messages')
      .select('attachment_descriptors')
      .eq('workspace_id', input.context.workspaceId)
      .eq('id', messageId)
      .maybeSingle();

    if (readError || !existing) continue;
    const current = Array.isArray(existing.attachment_descriptors)
      ? (existing.attachment_descriptors as Json[])
      : [];

    await client
      .from('messages')
      .update({ attachment_descriptors: [...current, ...descriptors] as never })
      .eq('workspace_id', input.context.workspaceId)
      .eq('id', messageId);
  }

  return { copied, skipped };
}

async function copyOneFile(input: {
  context: ActorContext;
  file: SourceFileRow;
  targetChatId: ProductId;
  targetMessageId: string;
}): Promise<Record<string, unknown>> {
  const client = createSupabaseAdminClient();
  const fileId = createProductId();
  const workspaceId = input.context.workspaceId;
  const targetKey = `${workspaceId}/${fileId}`;

  const { error: copyError } = await client.storage
    .from(PRIVATE_FILE_BUCKET)
    .copy(input.file.storage_object_key, targetKey);

  if (copyError) throw new Error(copyError.message);

  const now = Date.now();
  const { error: insertError } = await client.from('file_objects').insert({
    chat_id: input.targetChatId,
    checksum_sha256: input.file.checksum_sha256,
    declared_byte_size: input.file.declared_byte_size,
    expires_at: new Date(now + FILE_ROW_TTL_MS).toISOString(),
    id: fileId,
    idempotency_key: createProductId(),
    message_id: input.targetMessageId,
    metadata: {} as never,
    mime_type: input.file.mime_type,
    original_filename: input.file.original_filename,
    purpose: input.file.purpose,
    ready_at: new Date(now).toISOString(),
    request_hash: createHash('sha256').update(`${fileId}:${input.file.storage_object_key}`).digest('hex'),
    status: 'ready',
    storage_bucket: PRIVATE_FILE_BUCKET,
    storage_object_key: targetKey,
    uploaded_by_actor_id: input.context.actorId,
    verified_byte_size: input.file.verified_byte_size,
    workspace_id: workspaceId,
  });

  if (insertError) {
    await client.storage.from(PRIVATE_FILE_BUCKET).remove([targetKey]);
    throw new Error(insertError.message);
  }

  return {
    category: categoryFor(input.file.mime_type),
    fileId,
    id: fileId,
    mimeType: input.file.mime_type,
    name: input.file.original_filename,
    size: Number(input.file.verified_byte_size ?? input.file.declared_byte_size ?? 0),
    source: 'computer',
  };
}

function categoryFor(mimeType: string): string {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'document';
}
