import { z } from 'zod';
import type { ChatRecord, MessageRecord } from '@/lib/chats/types';
import {
  SHARED_CHAT_MAX_CONTENT_CHARS,
  SHARED_CHAT_MAX_MESSAGES,
  SHARED_CHAT_SNAPSHOT_VERSION,
  type SharedChatAttachment,
  type SharedChatAttachmentKind,
  type SharedChatMessage,
  type SharedChatRole,
  type SharedChatSnapshot,
} from './types.ts';

const sharedChatRoleSchema = z.enum(['user', 'assistant', 'system', 'tool']);
const sharedChatModeSchema = z.enum(['chat', 'search', 'research']);

const sharedChatAttachmentSchema = z.object({
  fileId: z.string().min(1).max(64),
  kind: z.enum(['image', 'video', 'audio', 'pdf', 'file']),
  mimeType: z.string().min(1).max(200),
  name: z.string().min(1).max(300),
  size: z.number().int().nonnegative(),
});

const sharedChatMessageSchema = z.object({
  id: z.string().min(1).max(64),
  role: sharedChatRoleSchema,
  position: z.number().int().nonnegative(),
  content: z.string().max(SHARED_CHAT_MAX_CONTENT_CHARS),
  modelId: z.string().max(200).nullable(),
  createdAt: z.string().min(1).max(64),
  completedAt: z.string().min(1).max(64).nullable(),
  sources: z.array(z.record(z.string(), z.unknown())).max(200),
  attachments: z.array(sharedChatAttachmentSchema).max(50).default([]),
  taskActions: z.number().int().nonnegative().default(0),
});

export const sharedChatSnapshotSchema = z.object({
  version: z.literal(SHARED_CHAT_SNAPSHOT_VERSION),
  capturedAt: z.string().min(1).max(64),
  chat: z.object({
    id: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    modelId: z.string().min(1).max(200),
    mode: sharedChatModeSchema,
    createdAt: z.string().min(1).max(64),
    updatedAt: z.string().min(1).max(64),
  }),
  messages: z.array(sharedChatMessageSchema).max(SHARED_CHAT_MAX_MESSAGES),
});

export function parseSharedChatSnapshot(value: unknown): SharedChatSnapshot | null {
  const parsed = sharedChatSnapshotSchema.safeParse(value);
  return parsed.success ? (parsed.data as SharedChatSnapshot) : null;
}

/**
 * Turns a chat and its turns into the frozen document every reader sees.
 *
 * Only finished assistant turns are captured: a streaming or failed turn would
 * otherwise be frozen mid-sentence on a public page forever. User turns are
 * kept as written so the transcript still reads as a conversation.
 */
export interface ShareableFileRecord {
  fileId: string;
  messageId: string;
  mimeType: string;
  name: string;
  size: number;
}

export function createSharedChatSnapshot(input: {
  capturedAt: string;
  chat: ChatRecord;
  files?: ShareableFileRecord[];
  messages: MessageRecord[];
}): { messageIds: string[]; snapshot: SharedChatSnapshot } {
  const ordered = [...input.messages].sort((a, b) => a.position - b.position);
  const captured: SharedChatMessage[] = [];
  const messageIds: string[] = [];

  for (const message of ordered) {
    if (captured.length >= SHARED_CHAT_MAX_MESSAGES) break;
    if (!isShareableRole(message.role)) continue;
    if (!isFinishedTurn(message)) continue;

    const scrubbed = scrubSharedContent(message.content);

    captured.push({
      id: message.id,
      role: message.role,
      position: message.position,
      content: scrubbed.content.slice(0, SHARED_CHAT_MAX_CONTENT_CHARS),
      modelId: message.modelId ?? null,
      createdAt: message.createdAt,
      completedAt: message.completedAt,
      sources: message.sourceDescriptors.map(descriptor => ({ ...descriptor })),
      attachments: attachmentsFor(message.id, input.files ?? []),
      taskActions: scrubbed.taskActions,
    });
    messageIds.push(message.id);
  }

  return {
    messageIds,
    snapshot: {
      version: SHARED_CHAT_SNAPSHOT_VERSION,
      capturedAt: input.capturedAt,
      chat: {
        id: input.chat.id,
        title: input.chat.title,
        modelId: input.chat.modelId,
        mode: input.chat.mode,
        createdAt: input.chat.createdAt,
        updatedAt: input.chat.updatedAt,
      },
      messages: captured,
    },
  };
}

/**
 * A turn is shareable when it is not in flight and did not fail. Persisted
 * assistant turns are stored as 'accepted' once their stream has been written,
 * so 'completed' alone would drop every answer in the chat.
 */
function isFinishedTurn(message: MessageRecord): boolean {
  if (message.status === 'streaming' || message.status === 'failed') return false;
  if (message.status === 'cancelled') return false;
  if (message.role === 'assistant') {
    return message.status === 'accepted' || message.status === 'completed';
  }
  return true;
}

function isShareableRole(role: MessageRecord['role']): role is SharedChatRole {
  return role === 'user' || role === 'assistant' || role === 'system' || role === 'tool';
}

function attachmentsFor(
  messageId: string,
  files: ShareableFileRecord[],
): SharedChatAttachment[] {
  return files
    .filter(file => file.messageId === messageId)
    .map(file => ({
      fileId: file.fileId,
      kind: attachmentKind(file.mimeType),
      mimeType: file.mimeType,
      name: file.name,
      size: file.size,
    }));
}

export function attachmentKind(mimeType: string): SharedChatAttachmentKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'file';
}

const TASK_STEP_MARKER = /<search-loading\b[^>]*\/>/g;
const RESEARCH_STEP_MARKER = /<research-step\b[^>]*\/?>/g;
const SEARCH_RESULTS_BLOCK = /<search-results(?:\s+[^>]*)?>[\s\S]*?<\/search-results>/g;
const LEGACY_SOURCES_MARKER = /<search-sources\b[\s\S]*?(?:\/>|$)/g;

/**
 * A published page shows the answer, not the machinery that produced it.
 *
 * Tool labels, research stages and raw search payloads all live inside the
 * message content as markers. They are stripped before the snapshot is stored —
 * not merely hidden by the renderer — so a reader cannot recover them from the
 * page source or the network payload. Only the number of task steps survives,
 * which the shared page shows and which the reader sees in full once they
 * continue the conversation into their own account.
 */
export function scrubSharedContent(content: string): { content: string; taskActions: number } {
  const taskActions = (content.match(TASK_STEP_MARKER) ?? []).length;

  const scrubbed = content
    .replace(TASK_STEP_MARKER, '')
    .replace(RESEARCH_STEP_MARKER, '')
    .replace(SEARCH_RESULTS_BLOCK, '')
    .replace(LEGACY_SOURCES_MARKER, '');

  return { content: scrubbed, taskActions };
}
