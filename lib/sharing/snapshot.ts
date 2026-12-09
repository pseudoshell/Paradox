import { z } from 'zod';
import type { ChatRecord, MessageRecord } from '@/lib/chats/types';
import {
  SHARED_CHAT_MAX_CONTENT_CHARS,
  SHARED_CHAT_MAX_MESSAGES,
  SHARED_CHAT_SNAPSHOT_VERSION,
  type SharedChatMessage,
  type SharedChatRole,
  type SharedChatSnapshot,
} from './types.ts';

const sharedChatRoleSchema = z.enum(['user', 'assistant', 'system', 'tool']);
const sharedChatModeSchema = z.enum(['chat', 'search', 'research']);

const sharedChatMessageSchema = z.object({
  id: z.string().min(1).max(64),
  role: sharedChatRoleSchema,
  position: z.number().int().nonnegative(),
  content: z.string().max(SHARED_CHAT_MAX_CONTENT_CHARS),
  modelId: z.string().max(200).nullable(),
  createdAt: z.string().min(1).max(64),
  completedAt: z.string().min(1).max(64).nullable(),
  sources: z.array(z.record(z.string(), z.unknown())).max(200),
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
export function createSharedChatSnapshot(input: {
  capturedAt: string;
  chat: ChatRecord;
  messages: MessageRecord[];
}): { messageIds: string[]; snapshot: SharedChatSnapshot } {
  const ordered = [...input.messages].sort((a, b) => a.position - b.position);
  const captured: SharedChatMessage[] = [];
  const messageIds: string[] = [];

  for (const message of ordered) {
    if (captured.length >= SHARED_CHAT_MAX_MESSAGES) break;
    if (!isShareableRole(message.role)) continue;
    if (message.role === 'assistant' && message.status !== 'completed') continue;
    if (message.role === 'user' && message.status === 'failed') continue;

    captured.push({
      id: message.id,
      role: message.role,
      position: message.position,
      content: message.content.slice(0, SHARED_CHAT_MAX_CONTENT_CHARS),
      modelId: message.modelId ?? null,
      createdAt: message.createdAt,
      completedAt: message.completedAt,
      sources: message.sourceDescriptors.map(descriptor => ({ ...descriptor })),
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

function isShareableRole(role: MessageRecord['role']): role is SharedChatRole {
  return role === 'user' || role === 'assistant' || role === 'system' || role === 'tool';
}
