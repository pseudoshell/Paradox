"use client";

import { useCallback, useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import { useCustomToast } from '@/components/ui/custom-toast';
import { addMessageToSession, branchOffChat, createChatSession } from '@/hooks/use-chat-history';
import { setChatMemoryCache } from '@/lib/chats/memory-cache';
import type { ChatMessage, ChatPdfAttachment } from '../_lib/types';
import type { ChatAttachmentItem, AttachmentDescriptor } from '@/lib/attachments/types';
import { formatInlinedTextAttachment } from '@/lib/attachments/text-file-reader';

interface Options {
  chatId: string | null;
  messages: ChatMessage[];
  streamingMessage: ChatMessage | null;
  selectedModelId: string;
  setSelectedModelId: Dispatch<SetStateAction<string>>;
  attachments?: ChatAttachmentItem[];
  selectedImages: string[];
  selectedPDFs: ChatPdfAttachment[];
  clearAttachments: () => void;
  persistIntegrationsForChat: (chatId: string) => void;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  setIsInitialView: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setIsLoading: (value: boolean) => void;
  handleStop: () => void;
  handleLocalStop?: () => void;
  runStreaming: (chatId: string, modelId: string, history: ChatMessage[], user: ChatMessage, assistantId: number) => Promise<void>;
  triggerTitleGeneration: (chatId: string, query: string, modelId: string) => Promise<void>;
  conversationRef: MutableRefObject<ChatMessage[]>;
  isNewChatCreatedRef: MutableRefObject<boolean>;
  initialMessageCountRef: MutableRefObject<number>;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  closeSidebarSurfaces: () => void;
  isIncognito: boolean;
  researchEnabledRef?: { current: boolean };
  onChatCreated?: (chatId: string | null) => void;
}

export function useChatActions(options: Options) {
  const router = useRouter();
  const { showToast } = useCustomToast();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const selectedModelIdRef = useRef(options.selectedModelId);
  useEffect(() => {
    selectedModelIdRef.current = options.selectedModelId;
  }, [options.selectedModelId]);

  const resetToNewChat = useCallback((replaceRoute: boolean) => {
    const current = optionsRef.current;
    try {
      if (current.handleLocalStop) {
        current.handleLocalStop();
      } else {
        current.handleStop();
      }
    } catch {}
    current.closeSidebarSurfaces();
    if (typeof window !== 'undefined') {
      if (replaceRoute) {
        window.history.replaceState(null, '', '/chat');
      } else {
        window.history.pushState(null, '', '/chat');
      }
    }
    current.isNewChatCreatedRef.current = false;
    current.onChatCreated?.(null);
    current.setMessages([]);
    current.setStreamingMessage(null);
    current.setError(null);
    current.setIsInitialView(true);
    current.clearAttachments();
    current.setSelectedModelId('sonar');
    current.initialMessageCountRef.current = 0;
  }, []);

  const handleNewChat = useCallback(() => {
    resetToNewChat(false);
  }, [resetToNewChat]);

  const handleActiveChatDeleted = useCallback(() => {
    resetToNewChat(true);
  }, [resetToNewChat]);

  const handleSubmit = useCallback(async (text: string) => {
    const current = optionsRef.current;
    const promptAttachments = current.attachments ? [...current.attachments] : [];
    const hasAttachments = promptAttachments.length > 0;
    if (!text.trim() && current.selectedImages.length === 0 && current.selectedPDFs.length === 0 && !hasAttachments) return;

    // Await any in-flight uploading attachments
    if (promptAttachments.some(a => a.status === 'uploading' || a.status === 'compressing')) {
      const waitStart = Date.now();
      while (
        current.attachments?.some(a => a.status === 'uploading' || a.status === 'compressing') &&
        Date.now() - waitStart < 6000
      ) {
        await new Promise(r => setTimeout(r, 150));
      }
    }

    // Inline text/code files directly into the prompt so 100% of models can read them
    let promptMessage = text;
    for (const item of promptAttachments) {
      if (item.inlinedText) {
        promptMessage = formatInlinedTextAttachment(promptMessage, item.name, item.inlinedText);
      }
    }

    // Build descriptors safely without leaking browser-local blob: URLs or heavy base64 data: URLs
    // Media binaries live strictly in cloud storage. Stored descriptors contain only lightweight metadata (<200 bytes).
    const isUuid = (val?: string) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

    const promptDescriptors: AttachmentDescriptor[] = promptAttachments.map((a) => {
      const fileId = a.descriptor?.fileId
        || (isUuid(a.descriptor?.id) ? a.descriptor?.id : undefined)
        || (isUuid(a.id) ? a.id : undefined);

      // In incognito mode, keep ephemeral preview in memory; for cloud persistence, strictly strip data: and blob: URLs
      const safeDescriptorUrl = current.isIncognito
        ? (a.dataUrl || (a.previewUrl?.startsWith('data:') ? a.previewUrl : a.descriptor?.url))
        : (a.descriptor?.url && !a.descriptor.url.startsWith('data:') && !a.descriptor.url.startsWith('blob:')
            ? a.descriptor.url
            : undefined);

      return {
        id: a.descriptor?.id || a.id,
        fileId,
        name: a.name,
        size: a.size,
        mimeType: a.mimeType,
        category: a.category,
        storageObjectKey: a.descriptor?.storageObjectKey,
        url: safeDescriptorUrl,
      };
    });

    const safeImages = current.selectedImages.filter(
      (img) => typeof img === 'string' && !img.startsWith('blob:')
    );
    const promptImages = safeImages.length > 0 ? [...safeImages] : undefined;

    const safePDFs = current.selectedPDFs.filter(
      (pdf) => pdf && typeof pdf.data === 'string' && !pdf.data.startsWith('blob:')
    );
    const promptPDFs = safePDFs.length > 0 ? [...safePDFs] : undefined;
    current.clearAttachments();
    current.setError(null);
    const isNewChat = !current.chatId
      || (current.messages.length === 0 && !current.streamingMessage);

    const isResearch = Boolean(current.researchEnabledRef?.current);

    // Strictly isolated Temporary Chat path: zero storage writes
    if (current.isIncognito) {
      current.setIsInitialView(false);
      current.setIsLoading(true);
      const userMessageId = Date.now();
      const assistantMessageId = userMessageId + 1;

      const userMessage: ChatMessage = {
        id: userMessageId,
        role: 'user',
        content: promptMessage,
        images: promptImages,
        pdfs: promptPDFs,
        attachments: promptDescriptors.length > 0 ? promptDescriptors : undefined,
      };

      const inFlightAssistant = current.streamingMessage && current.streamingMessage.content?.trim().length > 0
        ? current.streamingMessage
        : null;

      const baseMessages = inFlightAssistant ? [...current.messages, inFlightAssistant] : current.messages;

      current.setMessages([...baseMessages, userMessage]);
      current.setStreamingMessage({ id: assistantMessageId, role: 'assistant', content: '', model: current.selectedModelId });
      setTimeout(() => current.messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);

      const completedHistory = baseMessages.map(message => ({
        id: message.id,
        role: message.role as 'user' | 'assistant',
        content: message.content,
        images: message.images,
        pdfs: message.pdfs,
        attachments: message.attachments,
      }));

      await current.runStreaming(
        'temporary',
        current.selectedModelId,
        completedHistory,
        userMessage,
        assistantMessageId,
      );
      return;
    }

    if (isNewChat) {
      const userMessageId = Date.now();
      const assistantMessageId = userMessageId + 1;

      const userMessage: ChatMessage = {
        id: userMessageId,
        position: 0,
        role: 'user',
        content: promptMessage,
        images: promptImages,
        pdfs: promptPDFs,
        attachments: promptDescriptors.length > 0 ? promptDescriptors : undefined,
      };

      // 1. Optimistically mount the turn on Frame 1 (identical smooth flow as temporary chat)
      current.setIsInitialView(false);
      current.setIsLoading(true);
      current.setMessages([userMessage]);
      current.setStreamingMessage({
        id: assistantMessageId,
        position: 1,
        role: 'assistant',
        content: '',
        model: current.selectedModelId,
      });
      current.initialMessageCountRef.current = 0;
      setTimeout(() => current.messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);

      const title = text.trim().substring(0, 30) || (promptAttachments[0]?.name ? `File: ${promptAttachments[0].name.substring(0, 24)}` : 'New Chat');

      try {
        const newChatId = await createChatSession(current.selectedModelId, title);
        current.isNewChatCreatedRef.current = true;
        current.persistIntegrationsForChat(newChatId);

        // Pre-populate chat memory cache so any cache lookups find this turn
        setChatMemoryCache(newChatId, {
          cloudUpdatedAt: new Date().toISOString(),
          hasMore: false,
          messages: [userMessage],
          oldestPosition: 0,
          modelId: current.selectedModelId,
        });

        if (typeof window !== 'undefined') {
          sessionStorage.setItem(`paradox:active-turn:${newChatId}`, 'true');
          sessionStorage.setItem(`paradox:active-turn-model:${newChatId}`, current.selectedModelId);
          sessionStorage.setItem(`paradox:active-turn-user-message:${newChatId}`, JSON.stringify(userMessage));
        }

        // Update the browser URL smoothly without triggering an unmount or route flash
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/chat/${newChatId}`);
        }
        current.onChatCreated?.(newChatId);

        // Persist the user turn BEFORE the stream starts. The server-side context hydration
        // persists this same turn authoritatively, so committing it here first lets it detect
        // the existing row instead of writing a second, identical one.
        await addMessageToSession(newChatId, 'user', promptMessage, promptImages, promptPDFs, {
          skipCloudAppend: isResearch,
          attachmentDescriptors: promptDescriptors.length > 0 ? promptDescriptors : undefined,
          awaitCloudAppend: true,
        });

        // Launch streaming
        await current.runStreaming(
          newChatId,
          current.selectedModelId,
          [],
          userMessage,
          assistantMessageId,
        );
      } catch (error) {
        console.error('Failed to initialize new chat:', error);
        current.isNewChatCreatedRef.current = false;
        current.setError(
          error instanceof Error && error.message.trim()
            ? error.message
            : 'Failed to create new conversation',
        );
        current.setIsLoading(false);
      }
      return;
    }

    // 1. If an assistant turn was currently streaming, commit its content so it is never dropped
    const inFlightAssistant = current.streamingMessage && current.streamingMessage.content?.trim().length > 0
      ? current.streamingMessage
      : null;

    let baseMessages = current.messages;
    if (inFlightAssistant) {
      baseMessages = [...baseMessages, inFlightAssistant];

      // Persist the in-flight assistant response to local Dexie and Supabase cloud
      void addMessageToSession(
        current.chatId!,
        'assistant',
        inFlightAssistant.content,
        inFlightAssistant.images,
        inFlightAssistant.pdfs,
        {
          model: inFlightAssistant.model || current.selectedModelId,
          attachmentDescriptors: inFlightAssistant.attachments,
        }
      );
    }

    const userMessageId = Date.now();
    const assistantMessageId = userMessageId + 1;

    const lastMessage = baseMessages[baseMessages.length - 1];
    const nextUserPosition = typeof lastMessage?.position === 'number'
      ? lastMessage.position + 1
      : baseMessages.length;
    const nextAssistantPosition = nextUserPosition + 1;

    current.setIsLoading(true);
    current.setMessages([...baseMessages, {
      id: userMessageId,
      position: nextUserPosition,
      role: 'user',
      content: promptMessage,
      images: promptImages,
      pdfs: promptPDFs,
      attachments: promptDescriptors.length > 0 ? promptDescriptors : undefined,
    }]);
    current.setStreamingMessage({
      id: assistantMessageId,
      position: nextAssistantPosition,
      role: 'assistant',
      content: '',
      model: current.selectedModelId,
    });
    setTimeout(() => current.messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);

    if (typeof window !== 'undefined' && current.chatId) {
      sessionStorage.setItem(`paradox:active-turn:${current.chatId}`, 'true');
      sessionStorage.setItem(`paradox:active-turn-model:${current.chatId}`, current.selectedModelId);
      sessionStorage.setItem(`paradox:active-turn-user-message:${current.chatId}`, JSON.stringify({
        id: userMessageId,
        position: nextUserPosition,
        role: 'user',
        content: promptMessage,
        images: promptImages,
        pdfs: promptPDFs,
        attachments: promptDescriptors.length > 0 ? promptDescriptors : undefined,
      }));
    }

    // Persist the user turn BEFORE the stream starts. The server-side context hydration
    // persists this same turn authoritatively, so committing it here first lets it detect
    // the existing row instead of writing a second, identical one.
    await addMessageToSession(
      current.chatId!,
      'user',
      promptMessage,
      promptImages,
      promptPDFs,
      {
        skipCloudAppend: isResearch,
        attachmentDescriptors: promptDescriptors.length > 0 ? promptDescriptors : undefined,
        awaitCloudAppend: true,
      },
    );

    const userMessage: ChatMessage = {
      id: userMessageId,
      position: nextUserPosition,
      role: 'user',
      content: promptMessage,
      images: promptImages,
      pdfs: promptPDFs,
      attachments: promptDescriptors.length > 0 ? promptDescriptors : undefined,
    };
    const completedHistory = baseMessages.map(message => ({
      id: message.id,
      position: message.position,
      role: message.role as 'user' | 'assistant',
      content: message.content,
      images: message.images,
      pdfs: message.pdfs,
      attachments: message.attachments,
    }));

    try {
      await current.runStreaming(
        current.chatId!,
        current.selectedModelId,
        completedHistory,
        userMessage,
        assistantMessageId,
      );
    } catch (err: any) {
      const isAbort =
        err?.name === 'AbortError' ||
        err?.message === 'Aborted' ||
        String(err?.message || '').toLowerCase().includes('abort');
      if (!isAbort) {
        console.error('Streaming failed in handleSubmit:', err);
      }
    }
  }, [router]);

  const handleBranchOff = useCallback(async (messageIndex: number, position?: number) => {
    const current = optionsRef.current;
    if (current.isIncognito) {
      showToast({
        title: 'Branching unavailable',
        message: 'Branching is disabled for temporary ephemeral chats.',
        type: 'info',
      });
      return;
    }
    if (!current.chatId) return;
    try {
      const targetMsg = current.messages[messageIndex];
      const branchPosition = typeof position === 'number'
        ? position
        : (typeof targetMsg?.position === 'number' ? targetMsg.position : messageIndex);

      const sliceEndIndex = messageIndex >= 0 && messageIndex < current.messages.length
        ? messageIndex
        : current.messages.findIndex(m => m.position === branchPosition);

      const sourceSlice = sliceEndIndex >= 0
        ? current.messages.slice(0, sliceEndIndex + 1)
        : current.messages;

      const newChatId = await branchOffChat(
        current.chatId,
        branchPosition,
        selectedModelIdRef.current,
        sourceSlice,
      );
      showToast({
        title: 'Conversation branched',
        message: 'New chat created preserving history up to this point.',
        type: 'success',
      });
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', `/chat/${newChatId}`);
      }
      current.onChatCreated?.(newChatId);

    } catch (error) {
      console.error('Failed to branch off chat:', error);
      showToast({
        title: 'Failed to branch',
        message: 'There was a problem branching this conversation.',
        type: 'error',
      });
    }
  }, [showToast]);

  return { handleNewChat, handleActiveChatDeleted, handleSubmit, handleBranchOff };
}
