/**
 * One place that turns a finished assistant answer into something durable.
 *
 * The live stream and the resume path both end with the same two obligations:
 * make sure the cloud has the message, and make sure this device's cache does
 * too. Keeping that here means the two paths cannot drift — and when the server
 * has already written the row (a stop, a failure, a completion it reported by
 * id) the cloud write is skipped rather than duplicated.
 */
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import { appendCloudMessage } from '@/lib/chats/client';
import { db } from '@/lib/db';

export interface PersistSettledTurnInput {
  chatId: string | null;
  content: string;
  modelId?: string;
  attachments?: SharedFileDescriptor[];
  /** The row the server already wrote for this turn, when it reported one. */
  serverMessageId?: string | null;
  /** True when the answer only ever existed on this device. */
  ephemeral?: boolean;
  /** Skip the cloud write because another writer owns persistence. */
  skipCloud?: boolean;
}

export interface PersistedTurn {
  messageId?: string;
  position?: number;
}

function hasContent(content: string): boolean {
  return content.trim().length > 0;
}

async function writeCloud(input: PersistSettledTurnInput, content: string): Promise<PersistedTurn> {
  const result: any = await appendCloudMessage(input.chatId!, {
    role: 'assistant',
    content,
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.attachments?.length
      ? { attachmentDescriptors: input.attachments as unknown as Record<string, unknown>[] }
      : {}),
  });

  const updatedAt = result?.message?.updatedAt || result?.message?.createdAt;
  if (updatedAt && input.chatId) {
    await db.chats
      .update(input.chatId, {
        cloudUpdatedAt: String(updatedAt),
        lastSyncedAt: Date.now(),
        updatedAt: Date.now(),
      })
      .catch(() => {});
  }

  return {
    messageId: typeof result?.message?.id === 'string' ? result.message.id : undefined,
    position: typeof result?.message?.position === 'number' ? result.message.position : undefined,
  };
}

/**
 * Upserts the tail of the local cache without creating a second copy of a turn
 * that is already there: an empty assistant row is filled in, identical content
 * is left alone, anything else is appended.
 */
async function writeLocal(input: PersistSettledTurnInput, content: string): Promise<void> {
  if (!input.chatId) return;

  await db.chats
    .update(input.chatId, { updatedAt: Date.now(), ...(input.modelId ? { modelMode: input.modelId } : {}) })
    .catch(() => {});

  const existing = await db.messages.where('chatId').equals(input.chatId).reverse().first();
  const attachmentFields = input.attachments?.length ? { attachments: [...input.attachments] } : {};

  if (existing?.id !== undefined && existing.role === 'assistant' && !existing.content.trim()) {
    await db.messages
      .update(existing.id, { content, ...(input.modelId ? { model: input.modelId } : {}), ...attachmentFields })
      .catch(() => {});
    return;
  }

  if (existing?.role === 'assistant' && existing.content.trim() === content.trim()) return;

  await db.messages
    .add({
      chatId: input.chatId,
      content,
      createdAt: Date.now(),
      role: 'assistant',
      ...(input.modelId ? { model: input.modelId } : {}),
      ...attachmentFields,
    })
    .catch(() => {});
}

export async function persistSettledTurn(input: PersistSettledTurnInput): Promise<PersistedTurn> {
  const content = input.content;
  if (!hasContent(content) || input.ephemeral) return {};

  let persisted: PersistedTurn = { messageId: input.serverMessageId ?? undefined };

  if (input.chatId && !input.skipCloud && !input.serverMessageId) {
    try {
      persisted = await writeCloud(input, content);
    } catch (error) {
      console.warn('[Chat Turn] Cloud persistence failed, keeping the local copy:', error);
    }
  }

  await writeLocal(input, content);
  return persisted;
}
