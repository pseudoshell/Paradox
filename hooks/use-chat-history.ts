import { db, type ChatSession, type ChatMessage } from '@/lib/db';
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
      new CustomEvent('paradox:chat-created', { detail: { chatId: id } }),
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


export const addMessageToSession = async (
  chatId: string,
  role: 'user' | 'assistant',
  content: string,
  images?: string[],
  pdfs?: { name: string; data: string }[],
  options?: { skipCloudAppend?: boolean }
): Promise<number> => {
  if (content && content.trim().length > 0 && !options?.skipCloudAppend) {
    appendCloudMessage(chatId, { role, content }).catch((err) => {
      console.warn('Cloud appendMessage failed, cached locally:', err);
    });
  }



  const msg: ChatMessage = {

    chatId,
    role,
    content,
    images,
    pdfs,
    createdAt: Date.now(),
  };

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
 * Branch off a new chat from an existing conversation at a specific message index.
 * Deep-copies messages from index 0 through branchAtIndex (inclusive) plus their
 * associated library files and payloads into a new independent ChatSession.
 *
 * @param sourceChatId  The ID of the parent chat to branch from.
 * @param branchAtIndex The inclusive index of the last message to copy (0-based).
 * @param modelMode     The model ID to assign to the branched session.
 * @returns The new chat's ID.
 */
export const branchOffChat = async (
  sourceChatId: string,
  branchAtIndex: number,
  modelMode: string,
): Promise<string> => {
  const generatedId = createProductId();
  const validModelId = MODELS_REGISTRY.some(m => m.id === modelMode) ? modelMode : 'sonar';
  let branchResult: { id: string; title: string; mode?: string; modelId?: string } | null = null;

  try {
    const branch = await branchCloudChat(sourceChatId, {
      branchAtPosition: Math.max(0, branchAtIndex),
      branchChatId: generatedId,
      modelId: validModelId,
    });
    branchResult = branch;
  } catch (error) {
    console.error('Cloud branchChat failed:', error);
    throw error;
  }

  const newChatId = branchResult?.id || generatedId;

  // 1. Read source messages in chronological order

  const sourceMessages = await db.messages
    .where('chatId')
    .equals(sourceChatId)
    .sortBy('createdAt');

  // Clamp to valid bounds
  const lastIndex = Math.min(branchAtIndex, sourceMessages.length - 1);

  // Fetch the parent chat session details
  const sourceChat = await db.chats.get(sourceChatId);
  const rawTitle = sourceChat?.title || 'Branch';
  const cleanBaseTitle = rawTitle.replace(/(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i, '').trim() || rawTitle;

  // 2. Create the branched session in Dexie
  const now = Date.now();
  const session: ChatSession = {
    id: newChatId,
    title: cleanBaseTitle ? `${cleanBaseTitle} (branch)` : 'Branch',
    createdAt: now,
    updatedAt: now,
    modelMode,
    branchedFromChatId: sourceChatId,
    branchedAtIndex: lastIndex,
  };
  try {
    await db.chats.add(session);
  } catch {
    // Dexie add
  }

  // 3. Deep-copy messages 0..lastIndex with fresh timestamps to preserve ordering
  const baseTime = Date.now();
  const oldMessageIds: number[] = [];
  const messageIdMap = new Map<number, number>();

  for (let i = 0; i <= lastIndex; i++) {
    const src = sourceMessages[i];
    if (!src) continue;
    oldMessageIds.push(src.id!);

    const newMsg: ChatMessage = {
      chatId: newChatId,
      role: src.role,
      content: src.content,
      images: src.images ? [...src.images] : undefined,
      pdfs: src.pdfs ? src.pdfs.map((p) => ({ ...p })) : undefined,
      createdAt: baseTime + i, // incremental to preserve sort order
    };
    try {
      const newMessageId = (await db.messages.add(newMsg)) as number;
      messageIdMap.set(src.id!, newMessageId);
    } catch {
      // Dexie add
    }
  }


  // 4. Copy associated library files and their payloads
  const sourceLibFiles = await db.library
    .where('chatId')
    .equals(sourceChatId)
    .toArray();

  const relevantFiles = sourceLibFiles.filter(
    f => f.messageId !== undefined && oldMessageIds.includes(f.messageId)
  );

  for (const file of relevantFiles) {
    const targetMessageId = file.messageId === undefined
      ? undefined
      : messageIdMap.get(file.messageId);
    const newFileId = await db.library.add({
      chatId: newChatId,
      messageId: targetMessageId,
      name: file.name,
      type: file.type,
      mimeType: file.mimeType,
      createdAt: Date.now(),
    });

    // Copy the payload if it exists in the separate payloads table
    if (file.id !== undefined) {
      const payload = await db.libraryPayloads.get(file.id);
      if (payload) {
        await db.libraryPayloads.add({
          fileId: newFileId as number,
          data: payload.data,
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
    for (let i = 0; i <= lastIndex; i++) {
      const sourceMessage = sourceMessages[i];
      const targetMessageId = messageIdMap.get(sourceMessage.id!);
      if (targetMessageId === undefined) continue;
      const remappedContent = remapArtifactReferences(sourceMessage.content, artifactIdMap);
      if (remappedContent !== sourceMessage.content) {
        await db.messages.update(targetMessageId, { content: remappedContent });
      }
    }
  }

  if (typeof window !== 'undefined') {
    const rawResultTitle = branchResult?.title || (cleanBaseTitle ? `${cleanBaseTitle} (branch)` : 'Branch');
    const cleanEventTitle = rawResultTitle.replace(/(?:\s*[\(\[](?:branch|branched)[\)\]]\s*)+$/i, '').trim() || 'Branch';

    window.dispatchEvent(
      new CustomEvent('paradox:chat-created', {
        detail: {
          chatId: newChatId,
          modelId: validModelId,
          parentChatId: sourceChatId,
          title: cleanEventTitle,
        },
      }),
    );
  }

  return newChatId;

};



