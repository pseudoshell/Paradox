import { db, type ChatSession, type ChatMessage as DexieChatMessage } from '@/lib/db';
import { artifactRepository } from '@/lib/artifacts/repository';
import { remapArtifactReferences } from '@/lib/artifacts/reference';
import {
  appendCloudMessage,
  branchCloudChat,
  createCloudChat,
  deleteCloudChat,
  renameCloudChat,
} from '@/lib/chats/client';
import { MODELS_REGISTRY } from '@/lib/models';
import { createProductId } from '@/lib/cloud/ids';
import { cleanChatTitle } from '@/lib/chats/title-utils';
import { setChatMemoryCache } from '@/lib/chats/memory-cache';
import type { ChatMessage } from '@/app/(main)/chat/[[...chatId]]/_lib/types';

export const createChatSession = async (
  modelMode: string,
  title: string = 'New Chat',
): Promise<string> => {
  let cloudChatId: string | null = null;
  try {
    const validMode =
      modelMode === 'research' || modelMode === 'search' ? modelMode : 'chat';
    const cloudChat = await createCloudChat({
      mode: validMode,
      modelId: modelMode || 'default',
      title,
    });
    cloudChatId = cloudChat.id;
  } catch (error) {
    console.warn('Cloud createChat failed, fallback to local UUID:', error);
  }

  const id = cloudChatId || createProductId();
  const now = Date.now();
  const session: ChatSession = {
    createdAt: now,
    id,
    modelMode,
    title,
    updatedAt: now,
  };

  try {
    await db.chats.put(session);
  } catch {
    // Dexie write
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('paradox:chat-created', {
        detail: {
          chatId: id,
          modelId: modelMode,
          title,
        },
      }),
    );
  }

  return id;
};

export const deleteChatSession = async (chatId: string): Promise<void> => {
  try {
    await deleteCloudChat(chatId);
  } catch (error) {
    console.warn('Cloud deleteChat failed:', error);
  }

  try {
    await db.chats.delete(chatId);
    await db.messages.where('chatId').equals(chatId).delete();
    await artifactRepository.deleteForChat(chatId);

    // Clean up library files and their payloads
    const files = await db.library.where('chatId').equals(chatId).toArray();
    for (const file of files) {
      if (file.id !== undefined) {
        await db.libraryPayloads.delete(file.id);
      }
    }
    await db.library.where('chatId').equals(chatId).delete();
  } catch {
    // Dexie delete
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('paradox:chat-deleted', { detail: { chatId } }),
    );
  }
};

export const renameChatSession = async (
  chatId: string,
  newTitle: string,
): Promise<void> => {
  try {
    await renameCloudChat(chatId, newTitle);
  } catch (error) {
    console.warn('Cloud renameChat failed:', error);
  }

  try {
    await db.chats.update(chatId, { title: newTitle, updatedAt: Date.now() });
  } catch {
    // Dexie update
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('paradox:chat-renamed', {
        detail: { chatId, title: newTitle },
      }),
    );
  }
};


/** Upper bound on how long the send path will wait for the user turn to reach the cloud. */
const CLOUD_APPEND_AWAIT_TIMEOUT_MS = 4000;

export const addMessageToSession = async (
  chatId: string,
  role: 'user' | 'assistant',
  content: string,
  images?: string[],
  pdfs?: { name: string; data: string }[],
  options?: { skipCloudAppend?: boolean; attachmentDescriptors?: any[]; model?: string; awaitCloudAppend?: boolean }
): Promise<number> => {
  if (content && content.trim().length > 0 && !options?.skipCloudAppend) {
    // The cloud append is awaited when the caller needs the row committed before it continues.
    // The user turn is that case: lib/chats/server-context-hydration.server.ts also persists it
    // "authoritatively" during /api/chat, so committing it here first lets that path observe the
    // existing row instead of writing a second, identical one.
    const cloudAppend = appendCloudMessage(chatId, {
      role,
      content,
      modelId: options?.model,
      attachmentDescriptors: options?.attachmentDescriptors,
    })
      .then((res: any) => {
        const cloudUpdatedAt = res?.message?.updatedAt || res?.message?.createdAt;
        if (cloudUpdatedAt) {
          db.chats.update(chatId, {
            cloudUpdatedAt: String(cloudUpdatedAt),
            lastSyncedAt: Date.now(),
          }).catch(() => {});
        }
        return res;
      })
      .catch((err) => {
        console.warn('Cloud appendMessage failed, cached locally:', err);
        return null;
      });

    if (options?.awaitCloudAppend) {
      // Bounded: a slow or hanging network must never prevent the user from sending. If this
      // times out the server-side hydration still persists the turn, and the trailing-turn
      // check in chat_append_message collapses the two writes into one row.
      await Promise.race([
        cloudAppend,
        new Promise((resolve) => setTimeout(resolve, CLOUD_APPEND_AWAIT_TIMEOUT_MS)),
      ]);
    }
  }



  const msg: DexieChatMessage = {
    chatId,
    role,
    content,
    images,
    pdfs,
    createdAt: Date.now(),
    ...(options?.attachmentDescriptors ? { attachments: options.attachmentDescriptors } : {}),
    ...(options?.model ? { model: options.model } : {}),
  } as any;

  // Cache writes are best-effort mirrors of cloud state; failures must never
  // break the send path or surface as unhandled rejections.
  let messageId: number | undefined;
  try {
    messageId = (await db.messages.add(msg)) as number;
    await db.chats.update(chatId, { updatedAt: Date.now() });
  } catch {
    messageId = undefined;
  }
  const numericId = messageId ?? -1;

  // Simultaneously sync sent files to the library for index-lookup
  if (role === 'user') {
    try {
      if (images && images.length > 0) {
        for (let i = 0; i < images.length; i++) {
          const data = images[i];
          const mimeMatch = data.match(/^data:([^;]+);/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
          const ext = mimeType.split('/')[1] || 'png';
          const fileId = await db.library.add({
            chatId,
            messageId: numericId,
            name: `Image_${Date.now()}_${i}.${ext}`,
            type: 'image',
            mimeType,
            createdAt: Date.now(),
          });
          await db.libraryPayloads.add({
            fileId: fileId as number,
            data,
          });
        }
      }

      if (pdfs && pdfs.length > 0) {
        for (let i = 0; i < pdfs.length; i++) {
          const pdf = pdfs[i];
          const fileId = await db.library.add({
            chatId,
            messageId: numericId,
            name: pdf.name || `Document_${Date.now()}_${i}.pdf`,
            type: 'pdf',
            mimeType: 'application/pdf',
            createdAt: Date.now(),
          });
          await db.libraryPayloads.add({
            fileId: fileId as number,
            data: pdf.data,
          });
        }
      }
    } catch {
      // Library mirror is non-critical; cloud library remains authoritative.
    }
  }

  return numericId;
};

/**
 * Branch off a new chat from an existing conversation at a specific message index or position.
 * Deep-copies messages up to branchAtPosition into a new independent ChatSession,
 * pre-seeds the in-memory chat cache for 0ms restoration, mirrors to Dexie,
 * and notifies the sidebar optimistically.
 *
 * @param sourceChatId        The ID of the parent chat to branch from.
 * @param branchAtPosition    The inclusive position/index of the last message to copy.
 * @param modelMode           The model ID to assign to the branched session.
 * @param sourceMessagesInMem Optional in-memory message slice for zero-latency cache hydration.
 * @returns The new chat's ID.
 */
export const branchOffChat = async (
  sourceChatId: string,
  branchAtPosition: number,
  modelMode: string,
  sourceMessagesInMem?: ChatMessage[],
): Promise<string> => {
  const generatedId = createProductId();
  const validModelId = MODELS_REGISTRY.some((m) => m.id === modelMode) ? modelMode : 'sonar';
  let branchResult: {
    createdAt?: string;
    id: string;
    mode?: string;
    modelId?: string;
    title: string;
    updatedAt?: string;
  } | null = null;

  try {
    const branch = await branchCloudChat(sourceChatId, {
      branchAtPosition: Math.max(0, branchAtPosition),
      branchChatId: generatedId,
      modelId: validModelId,
    });
    branchResult = branch;
  } catch (error) {
    console.error('Cloud branchChat failed:', error);
    throw error;
  }

  const newChatId = branchResult?.id || generatedId;
  const now = Date.now();
  const nowIso = branchResult?.updatedAt || new Date().toISOString();

  // Fetch parent chat session details for clean title naming
  const sourceChat = await db.chats.get(sourceChatId).catch(() => null);
  const cleanBaseTitle = cleanChatTitle(sourceChat?.title, 'Branch');
  const sessionTitle = branchResult?.title || `${cleanBaseTitle} (branch)`;

  // 1. Prepare branched messages from in-memory slice
  let branchedSlice: ChatMessage[] = [];
  if (sourceMessagesInMem && sourceMessagesInMem.length > 0) {
    branchedSlice = sourceMessagesInMem.map((m, i) => ({
      content: m.content,
      id: m.id,
      images: m.images ? [...m.images] : undefined,
      pdfs: m.pdfs ? m.pdfs.map((p) => ({ ...p })) : undefined,
      position: typeof m.position === 'number' ? m.position : i,
      role: m.role as 'assistant' | 'system' | 'tool' | 'user',
      status: m.status || 'completed',
    }));
  }

  // 2. Immediately seed chatMemoryCache so routing to /chat/${newChatId} renders in 0ms with zero flicker
  if (branchedSlice.length > 0) {
    setChatMemoryCache(newChatId, {
      cloudUpdatedAt: nowIso,
      hasMore: false,
      messages: branchedSlice,
      oldestPosition: branchedSlice[0]?.position ?? null,
    });
  }

  // 3. Mirror session in Dexie
  const session: ChatSession = {
    branchedAtIndex: Math.max(0, branchAtPosition),
    branchedFromChatId: sourceChatId,
    cloudUpdatedAt: nowIso,
    createdAt: now,
    id: newChatId,
    modelMode: validModelId,
    title: sessionTitle,
    updatedAt: now,
  };
  try {
    await db.chats.put(session);
  } catch {
    // Dexie mirror non-blocking
  }

  // 4. Mirror messages in Dexie
  const baseTime = Date.now();
  const oldMessageIds: number[] = [];
  const messageIdMap = new Map<number, number>();

  if (branchedSlice.length > 0) {
    for (let i = 0; i < branchedSlice.length; i++) {
      const src = branchedSlice[i];
      const newMsg: DexieChatMessage = {
        chatId: newChatId,
        content: src.content,
        createdAt: baseTime + i,
        images: src.images ? [...src.images] : undefined,
        pdfs: src.pdfs ? src.pdfs.map((p) => ({ ...p })) : undefined,
        role: src.role === 'assistant' ? 'assistant' : 'user',
      };
      try {
        const newMessageId = (await db.messages.add(newMsg)) as number;
        if (typeof src.id === 'number') {
          messageIdMap.set(src.id, newMessageId);
          oldMessageIds.push(src.id);
        }
      } catch {
        // Dexie mirror non-blocking
      }
    }
  } else {
    try {
      const sourceMessages = await db.messages
        .where('chatId')
        .equals(sourceChatId)
        .sortBy('createdAt');
      const lastIndex = Math.min(branchAtPosition, sourceMessages.length - 1);
      for (let i = 0; i <= lastIndex; i++) {
        const src = sourceMessages[i];
        if (!src) continue;
        if (src.id) oldMessageIds.push(src.id);
        const newMsg: DexieChatMessage = {
          chatId: newChatId,
          content: src.content,
          createdAt: baseTime + i,
          images: src.images ? [...src.images] : undefined,
          pdfs: src.pdfs ? src.pdfs.map((p) => ({ ...p })) : undefined,
          role: src.role,
        };
        try {
          const newMessageId = (await db.messages.add(newMsg)) as number;
          if (src.id) messageIdMap.set(src.id, newMessageId);
        } catch {
          // Dexie mirror non-blocking
        }
      }
    } catch {
      // Fallback non-fatal
    }
  }

  // 5. Copy associated library files & artifacts if any
  try {
    const sourceLibFiles = await db.library
      .where('chatId')
      .equals(sourceChatId)
      .toArray();

    const relevantFiles = sourceLibFiles.filter(
      (f) => f.messageId !== undefined && oldMessageIds.includes(f.messageId),
    );

    for (const file of relevantFiles) {
      const targetMessageId = file.messageId === undefined
        ? undefined
        : messageIdMap.get(file.messageId);
      const newFileId = await db.library.add({
        chatId: newChatId,
        createdAt: Date.now(),
        messageId: targetMessageId,
        mimeType: file.mimeType,
        name: file.name,
        type: file.type,
      });

      if (file.id !== undefined) {
        const payload = await db.libraryPayloads.get(file.id);
        if (payload) {
          await db.libraryPayloads.add({
            data: payload.data,
            fileId: newFileId as number,
          });
        }
      }
    }

    const artifactIdMap = await artifactRepository.cloneForBranch(
      sourceChatId,
      newChatId,
      messageIdMap,
    );
    if (artifactIdMap.size > 0) {
      const branchedMsgs = await db.messages
        .where('chatId')
        .equals(newChatId)
        .toArray();
      for (const msg of branchedMsgs) {
        if (!msg.id) continue;
        const remapped = remapArtifactReferences(msg.content, artifactIdMap);
        if (remapped !== msg.content) {
          await db.messages.update(msg.id, { content: remapped });
        }
      }
    }
  } catch (err) {
    console.warn('Artifact / library clone for branch non-fatal error:', err);
  }

  // 6. Optimistic sidebar notification with full metadata
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('paradox:chat-created', {
        detail: {
          chatId: newChatId,
          createdAt: branchResult?.createdAt || nowIso,
          modelId: validModelId,
          parentChatId: sourceChatId,
          title: sessionTitle,
          updatedAt: nowIso,
        },
      }),
    );
  }

  return newChatId;
};



