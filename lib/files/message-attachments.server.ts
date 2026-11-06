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

/**
 * Binds the files a turn shared to the message that ends it.
 *
 * Two writes, both idempotent: the file rows move from their draft purpose to
 * `chat-attachment` and gain the chat and message they belong to, and the
 * message gains the descriptors the history renderer reads. A row that is
 * already bound is left alone, so a retried turn cannot steal a file from an
 * earlier message.
 */
export async function attachFilesToMessage(input: AttachFilesToMessageInput): Promise<void> {
  const descriptors = input.descriptors.filter((descriptor) => (
    UUID_FORMAT.test(descriptor.fileId)
  ));
  if (descriptors.length === 0) return;

  const client = createSupabaseAdminClient();
  const fileIds = descriptors
    .map((descriptor) => descriptor.fileId)
    .filter((fileId, index, all) => all.indexOf(fileId) === index);

  const { error: bindError } = await client
    .from('file_objects')
    .update({
      chat_id: input.chatId,
      message_id: input.messageId,
      purpose: 'chat-attachment',
    })
    .in('id', fileIds)
    .eq('workspace_id', input.actorContext.workspaceId)
    .is('chat_id', null);

  if (bindError) throw new AttachFilesError();

  const { error: messageError } = await client
    .from('messages')
    .update({ attachment_descriptors: descriptors as unknown as Json })
    .eq('id', input.messageId)
    .eq('chat_id', input.chatId)
    .eq('workspace_id', input.actorContext.workspaceId);

  if (messageError) throw new AttachFilesError();
}

/**
 * Releases files a turn shared but never kept, so a failed or cancelled turn
 * does not leave a ready object behind that no message points at.
 */
export async function releaseUnattachedFiles(input: {
  actorContext: ActorContext;
  descriptors: readonly SharedFileDescriptor[];
}): Promise<void> {
  const fileIds = input.descriptors
    .map((descriptor) => descriptor.fileId)
    .filter((fileId) => UUID_FORMAT.test(fileId));

  for (const fileId of fileIds) {
    await cloudFileRepository
      .markDeleted(input.actorContext, fileId as ProductId)
      .catch(() => undefined);
  }
}

export class AttachFilesError extends Error {
  readonly code = 'ATTACH_FILES_UNAVAILABLE';
  readonly retryable = true;

  constructor() {
    super('The shared files could not be attached to the message.');
    this.name = 'AttachFilesError';
  }
}
