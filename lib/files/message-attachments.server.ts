import 'server-only';

import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { cloudFileRepository } from './repository.server';
import type { Json } from '@/lib/supabase/database.types';

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AttachFilesToMessageInput {
  actorContext: ActorContext;
  chatId: string;
  descriptors: readonly SharedFileDescriptor[];
  messageId: string;
}

/** The file ids of the descriptors that name a real row, de-duplicated. */
export function attachableFileIds(descriptors: readonly { fileId: string }[]): string[] {
  const fileIds: string[] = [];
  for (const descriptor of descriptors) {
    if (UUID_FORMAT.test(descriptor.fileId) && !fileIds.includes(descriptor.fileId)) {
      fileIds.push(descriptor.fileId);
    }
  }
  return fileIds;
}

/**
 * Binds the files a turn shared to the message that ends it, in one write.
 *
 * `file_objects` is not writable by the API role, so this goes through
 * `file_attach_to_message`: it moves each file from its draft purpose to
 * `chat-attachment` with the chat and message it belongs to, and writes the
 * descriptors the history renderer reads, in the same transaction. A row that
 * is already bound to this message is left alone, so a retried save cannot
 * steal a file from an earlier message.
 */
export async function attachFilesToMessage(input: AttachFilesToMessageInput): Promise<void> {
  const fileIds = attachableFileIds(input.descriptors);
  if (fileIds.length === 0) return;

  const descriptors = input.descriptors.filter((descriptor) => (
    UUID_FORMAT.test(descriptor.fileId)
  ));

  const { error } = await createSupabaseAdminClient().rpc('file_attach_to_message', {
    target_workspace_id: input.actorContext.workspaceId,
    target_actor_id: input.actorContext.actorId,
    target_chat_id: input.chatId,
    target_message_id: input.messageId,
    target_file_ids: fileIds,
    target_attachment_descriptors: descriptors as unknown as Json,
  });

  if (error) throw new AttachFilesError(error.message);
}

/**
 * Binds already-uploaded files to the message that carries them without
 * touching descriptors the message already has.
 */
export async function bindFilesToMessage(input: {
  actorContext: ActorContext;
  chatId: string;
  fileIds: readonly string[];
  messageId: string;
}): Promise<void> {
  const fileIds = attachableFileIds(input.fileIds.map((fileId) => ({ fileId })));
  if (fileIds.length === 0) return;

  const { error } = await createSupabaseAdminClient().rpc('file_attach_to_message', {
    target_workspace_id: input.actorContext.workspaceId,
    target_actor_id: input.actorContext.actorId,
    target_chat_id: input.chatId,
    target_message_id: input.messageId,
    target_file_ids: fileIds,
    target_attachment_descriptors: null,
  });

  if (error) throw new AttachFilesError(error.message);
}

/**
 * Releases files a turn shared but never kept, so a failed or cancelled turn
 * does not leave a ready object behind that no message points at.
 */
export async function releaseUnattachedFiles(input: {
  actorContext: ActorContext;
  descriptors: readonly SharedFileDescriptor[];
}): Promise<void> {
  for (const fileId of attachableFileIds(input.descriptors)) {
    await cloudFileRepository
      .markDeleted(input.actorContext, fileId as ProductId)
      .catch(() => undefined);
  }
}

export class AttachFilesError extends Error {
  readonly code = 'ATTACH_FILES_UNAVAILABLE';
  readonly retryable = true;

  constructor(detail?: string) {
    super(detail
      ? `The shared files could not be attached to the message: ${detail}`
      : 'The shared files could not be attached to the message.');
    this.name = 'AttachFilesError';
  }
}
