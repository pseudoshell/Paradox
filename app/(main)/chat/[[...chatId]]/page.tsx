"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { useSidebarContext } from '@/components/chat/SidebarContext';
import { useChatCanvasWidth } from '@/components/chat/table/use-chat-canvas-width';
import { useVisualViewport } from '@/hooks/use-visual-viewport';
import { useCustomToast } from '@/components/ui/custom-toast';
import { cn } from '@/lib/utils';
import { ActiveChatComposer, type ChatComposerControls } from './_components/chat-page-composer';
import { ChatPageContent } from './_components/chat-page-content';
import { useChatAttachments } from './_hooks/use-chat-attachments';
import { useChatActions } from './_hooks/use-chat-actions';
import { useChatHistoryState } from './_hooks/use-chat-history-state';
import { useChatIntegrations } from './_hooks/use-chat-integrations';
import { useChatModes } from './_hooks/use-chat-modes';
import { saveChatScrollPosition, useChatScroll } from './_hooks/use-chat-scroll';
import { useChatStreaming } from './_hooks/use-chat-streaming';
import { useParadoxAutoResume } from './_hooks/use-paradox-auto-resume';
import { getChatModelId, getFreshChatMemory, getSidebarChatMetadata, setSidebarChatModel } from '@/lib/chats/memory-cache';
import { readStoredActiveTurnUserMessage } from '@/lib/chats/active-turn-restore';
import { DEFAULT_MODEL_ID, MODELS_REGISTRY } from '@/lib/models';
import type { ChatMessage, OpenSettingsTab } from './_lib/types';

export default function ChatPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useCustomToast();
  const [isIncognito, setIsIncognito] = useState(() => searchParams?.get('temp') === 'true');

  const routeChatId = useMemo(() => {
    if (isIncognito) return null;
    if (!params?.chatId) return null;
    return Array.isArray(params.chatId) ? params.chatId[0] : params.chatId;
  }, [params?.chatId, isIncognito]);

  const [createdChatId, setCreatedChatId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setCreatedChatId(undefined);
  }, [routeChatId]);

  const chatId = isIncognito ? null : (createdChatId !== undefined ? createdChatId : routeChatId);

  useEffect(() => {
    const isTemp = searchParams?.get('temp') === 'true';
    setIsIncognito(isTemp);
    if (isTemp && params?.chatId) {
      router.replace('/chat?temp=true');
    }
  }, [params?.chatId, router, searchParams]);

  const {
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobileSidebarOpen,
    setIsMobileSidebarOpen,
    isSearchActive,
    setIsSearchActive,
    isSettingsActive,
    setIsSettingsActive,
  } = useSidebarContext();
  const { bottomOffset: keyboardOffset } = useVisualViewport();
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (isIncognito || !chatId) return [];
    const memory = getFreshChatMemory(chatId);
    if (memory) return memory.messages;
    const activeUserMsg = readStoredActiveTurnUserMessage<ChatMessage>(chatId);
    return activeUserMsg ? [activeUserMsg] : [];
  });
  const [prevChatId, setPrevChatId] = useState(chatId);
  const [streamingMessage, setStreamingMessage] = useState<ChatMessage | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>(() => {
    if (typeof window !== 'undefined' && chatId) {
      const activeTurnModel = window.sessionStorage.getItem(`paradox:active-turn-model:${chatId}`);
      if (activeTurnModel && MODELS_REGISTRY.some((m) => m.id === activeTurnModel)) return activeTurnModel;
      const resolved = getChatModelId(chatId);
      if (resolved && MODELS_REGISTRY.some((m) => m.id === resolved)) return resolved;
    }
    return DEFAULT_MODEL_ID;
  });
  const [isInitialView, setIsInitialView] = useState(() => isIncognito || !chatId);
  const [isInputExpanded, setIsInputExpanded] = useState(false);
  const [expandedThinking, setExpandedThinking] = useState<number[]>([]);
  const isNewChatCreatedRef = useRef(false);
  /** Set by the auto-resume hook while it is following a turn on our behalf. */
  const stopAutoResumeRef = useRef<(() => void) | null>(null);
  const initialMessageCountRef = useRef(0);
  const columnRef = useRef<HTMLDivElement>(null);
  const [feedKey, setFeedKey] = useState<string>(() => chatId ?? 'initial-chat');

  // Synchronously swap messages during render when chatId changes:
  // This eliminates any paint delay, spinner flash, or previous-chat ghost frame.
  if (chatId !== prevChatId) {
    setPrevChatId(chatId);
    setError(null);
    if (isNewChatCreatedRef.current) {
      // Retain optimistic message and active stream during new chat URL sync.
      // Keep feedKey unchanged so the message motion container remains continuously mounted without blinking.
      setIsInitialView(false);
    } else {
      setFeedKey(chatId ?? `new-chat-${Date.now()}`);
      const cached = (!isIncognito && chatId) ? getFreshChatMemory(chatId) : null;
      if (cached) {
        setMessages(cached.messages);
        initialMessageCountRef.current = cached.messages.length;
        setIsInitialView(false);
      } else {
        const activeUserMsg = isIncognito ? null : readStoredActiveTurnUserMessage<ChatMessage>(chatId);
        const initialActiveMsg: ChatMessage[] = activeUserMsg ? [activeUserMsg] : [];
        setMessages(initialActiveMsg);
        initialMessageCountRef.current = initialActiveMsg.length;
        setIsInitialView(isIncognito || !chatId);
      }
      setStreamingMessage(null);
      if (typeof window !== 'undefined' && chatId) {
        const activeTurnModel = window.sessionStorage.getItem(`paradox:active-turn-model:${chatId}`);
        const resolved = (activeTurnModel && MODELS_REGISTRY.some((m) => m.id === activeTurnModel))
          ? activeTurnModel
          : getChatModelId(chatId);
        if (resolved && MODELS_REGISTRY.some((m) => m.id === resolved)) {
          setSelectedModelId(resolved);
        }
      }
    }
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const {
    researchEnabled,
    researchEnabledRef,
    handleToggleResearch,
  } = useChatModes();
  const {
    selectedMcpIds,
    selectedMcpIdsRef,
    handleToggleMcpId,
    persistForChat,
  } = useChatIntegrations(chatId);
  const {
    attachments,
    selectedImages,
    selectedPDFs,
    handleFileUpload,
    removeAttachment,
    removeImage,
    removePDF,
    clearAttachments,
  } = useChatAttachments({ selectedModelId, setError, chatId, isIncognito });
  const {
    isLoading,
    isLoadingRef,
    setIsLoadingState,
    handleStop,
    handleLocalStop,
    runStreaming,
    triggerTitleGeneration,
  } = useChatStreaming({
    chatId,
    researchEnabledRef,
    selectedMcpIdsRef,
    setMessages,
    setStreamingMessage,
    setError,
    isIncognito,
  });
  const {
    messagesEndRef,
    scrollContainerRef,
    contentRef,
    showScrollButton,
    scrollToBottom,
  } = useChatScroll({
    chatId,
    hasMessages: messages.length > 0 || Boolean(streamingMessage),
    isStreaming: isLoading,
  });
  useChatCanvasWidth(scrollContainerRef, columnRef);
  const {
    isLoadingHistory,
    historySettled,
    sentinelRef,
    conversationRef,
  } = useChatHistoryState({
    chatId,
    messages,
    streamingMessage,
    setMessages,
    setStreamingMessage,
    setSelectedModelId,
    setIsInitialView,
    setError,
    isLoading,
    isInitialView,
    isLoadingRef,
    handleStop: handleLocalStop,
    clearAttachments,
    runStreaming,
    scrollContainerRef,
    messagesEndRef,
    isIncognito,
    isNewChatCreatedRef,
    initialMessageCountRef,
  });

  useParadoxAutoResume({
    chatId,
    isIncognito,
    messages,
    setMessages,
    setStreamingMessage,
    setSelectedModelId,
    setIsLoadingState,
    isLoadingRef,
    isNewChatCreatedRef,
    stopRef: stopAutoResumeRef,
  });

  // One stop for the whole turn: the request this tab opened and the reattach
  // that may have replaced it. Both end, and what already rendered stays.
  const stopTurn = useCallback(() => {
    stopAutoResumeRef.current?.();
    handleStop();
  }, [handleStop]);

  const displayMessages = useMemo(() => {
    if (!streamingMessage) return messages;
    return [
      ...messages.filter(message => (
        (message.id === undefined || String(message.id) !== String(streamingMessage.id)) &&
        (message.position === undefined || streamingMessage.position === undefined || message.position !== streamingMessage.position)
      )),
      streamingMessage,
    ];
  }, [messages, streamingMessage]);

  useEffect(() => {
    if (messages.length + (streamingMessage ? 1 : 0) > 0 && isInitialView) {
      setIsInitialView(false);
    }
  }, [messages.length, Boolean(streamingMessage), isInitialView]);

  // The caret is drawn from `streamingMessage`, not from the answer, so any path
  // that finishes a turn without releasing that slot leaves a cursor blinking
  // under a finished answer. This holds the invariant directly: a streaming slot
  // may only exist while a turn is actually being watched here.
  useEffect(() => {
    if (!streamingMessage) return;
    // History already holds this exact answer: the slot is a duplicate, so the
    // caret has nothing left to indicate.
    const settledTwin = messages.some(message => (
      message.role === 'assistant'
      && String(message.id) === String(streamingMessage.id)
      && message.content === streamingMessage.content
    ));
    if (settledTwin) {
      setStreamingMessage(null);
      return;
    }
    if (isLoadingRef.current) return;
    const activeTurnMarker = chatId
      ? window.sessionStorage.getItem(`paradox:active-turn:${chatId}`)
      : null;
    if (activeTurnMarker) return;
    setStreamingMessage(null);
  }, [chatId, messages, streamingMessage]);

  const handleModelSelect = useCallback((newModelId: string) => {
    setSelectedModelId(newModelId);
    if (typeof window !== 'undefined' && chatId) {
      // Records the pick everywhere that can answer "which model is this chat
      // on": the session and durable selection, the sidebar entry, the chat's
      // memory entry, and Dexie.
      setSidebarChatModel(chatId, newModelId);
    }
  }, [chatId]);

  const selectChat = useCallback((id: string) => {
    if (id === chatId) {
      setIsSearchActive(false);
      setIsSettingsActive(false);
      return;
    }
    if (chatId && scrollContainerRef.current) {
      const c = scrollContainerRef.current;
      const isAtBottom = c.scrollHeight - (c.scrollTop + c.clientHeight) <= 80;
      saveChatScrollPosition(chatId, isAtBottom ? -1 : c.scrollTop);
    }
    handleLocalStop();
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/chat/${id}`);
      const targetModel = getChatModelId(id);
      if (targetModel && MODELS_REGISTRY.some((m) => m.id === targetModel)) {
        setSelectedModelId(targetModel);
      }
    }
    isNewChatCreatedRef.current = false;
    setCreatedChatId(id);
    setIsIncognito(false);
    setIsSearchActive(false);
    setIsSettingsActive(false);
  }, [chatId, handleLocalStop, scrollContainerRef, setIsSearchActive, setIsSettingsActive]);

  const closeSidebarSurfaces = useCallback(() => {
    setIsSearchActive(false);
    setIsSettingsActive(false);
  }, [setIsSearchActive, setIsSettingsActive]);

  const handleOpenSettingsTab = useCallback((tab: OpenSettingsTab) => {
    if (tab === 'integrations') {
      router.push('/apps');
      return;
    }
    setIsSettingsActive(true);
  }, [router, setIsSettingsActive]);

  const { handleNewChat: actionsHandleNewChat, handleActiveChatDeleted, handleSubmit, handleBranchOff } = useChatActions({
    chatId,
    messages,
    streamingMessage,
    selectedModelId,
    setSelectedModelId,
    attachments,
    selectedImages,
    selectedPDFs,
    clearAttachments,
    persistIntegrationsForChat: persistForChat,
    setMessages,
    setStreamingMessage,
    setIsInitialView,
    setError,
    setIsLoading: setIsLoadingState,
    handleStop,
    handleLocalStop,
    runStreaming,
    triggerTitleGeneration,
    conversationRef,
    isNewChatCreatedRef,
    initialMessageCountRef,
    messagesEndRef,
    scrollToBottom,
    closeSidebarSurfaces,
    isIncognito,
    researchEnabledRef,
    onChatCreated: setCreatedChatId,
  });

  const handleNewChat = useCallback(() => {
    if (chatId && scrollContainerRef.current) {
      const c = scrollContainerRef.current;
      const isAtBottom = c.scrollHeight - (c.scrollTop + c.clientHeight) <= 80;
      saveChatScrollPosition(chatId, isAtBottom ? -1 : c.scrollTop);
    }
    setCreatedChatId(null);
    setFeedKey(`new-chat-${Date.now()}`);
    if (isIncognito) {
      try { handleLocalStop(); } catch {}
      clearAttachments();
      setMessages([]);
      setError(null);
      setIsInitialView(true);
      initialMessageCountRef.current = 0;
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', '/chat?temp=true');
      }
      return;
    }
    actionsHandleNewChat();
  }, [chatId, scrollContainerRef, isIncognito, handleLocalStop, clearAttachments, setMessages, setError, setIsInitialView, initialMessageCountRef, actionsHandleNewChat]);

  const handleToggleIncognito = useCallback(() => {
    setCreatedChatId(null);
    try { handleStop(); } catch {}
    clearAttachments();
    setMessages([]);
    setError(null);
    setIsInitialView(true);
    initialMessageCountRef.current = 0;
    if (isIncognito) {
      setIsIncognito(false);
      router.push('/chat');
      showToast({
        title: 'Temporary chat closed',
        message: 'Returned to standard chat. No ephemeral data was saved.',
        type: 'info',
      });
    } else {
      setIsIncognito(true);
      router.push('/chat?temp=true');
      showToast({
        title: 'Temporary chat active',
        message: 'Messages and artifacts are strictly isolated and will not be saved.',
        type: 'info',
      });
    }
  }, [handleStop, clearAttachments, setMessages, setError, setIsInitialView, initialMessageCountRef, isIncognito, router, showToast]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('paradox:active-chat-changed', { detail: { chatId } }));
    }
  }, [chatId]);

  useEffect(() => {
    const handlePopState = () => {
      const pathname = window.location.pathname;
      const isTemp = new URLSearchParams(window.location.search).get('temp') === 'true';
      setIsIncognito(isTemp);
      if (pathname === '/chat' || pathname === '/') {
        setCreatedChatId(null);
        handleLocalStop();
        clearAttachments();
        setMessages([]);
        setError(null);
        setIsInitialView(true);
        initialMessageCountRef.current = 0;
      } else if (pathname.startsWith('/chat/')) {
        const id = pathname.slice('/chat/'.length).split('/')[0];
        if (id) {
          isNewChatCreatedRef.current = false;
          setCreatedChatId(id);
          setIsInitialView(false);
          const targetModel = getChatModelId(id);
          if (targetModel && MODELS_REGISTRY.some((m) => m.id === targetModel)) {
            setSelectedModelId(targetModel);
          }
        }
      }
    };

    const handleSelectChatEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{ chatId?: string }>;
      if (customEvent.detail?.chatId) {
        selectChat(customEvent.detail.chatId);
      }
    };

    const handleNewChatEvent = () => {
      handleNewChat();
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('paradox:select-chat', handleSelectChatEvent);
    window.addEventListener('paradox:new-chat', handleNewChatEvent);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('paradox:select-chat', handleSelectChatEvent);
      window.removeEventListener('paradox:new-chat', handleNewChatEvent);
    };
  }, [handleLocalStop, clearAttachments, initialMessageCountRef, selectChat, handleNewChat]);

  useEffect(() => {
    const handleChatDeleted = (event: Event) => {
      const customEvent = event as CustomEvent<{ chatId?: string }>;
      if (customEvent.detail?.chatId && customEvent.detail.chatId === chatId) {
        handleActiveChatDeleted();
      }
    };
    window.addEventListener('paradox:chat-deleted', handleChatDeleted);
    return () => {
      window.removeEventListener('paradox:chat-deleted', handleChatDeleted);
    };
  }, [chatId, handleActiveChatDeleted]);

  const composerControls = useMemo<ChatComposerControls>(() => ({
    handleSubmit,
    onStop: stopTurn,
    isLoading,
    selectedModelId,
    onSelectModel: handleModelSelect,
    handleFileUpload,
    attachments,
    removeAttachment,
    selectedImages,
    removeImage,
    selectedPDFs,
    removePDF,
    error,
    researchEnabled,
    onToggleResearch: handleToggleResearch,
    onExpandedChange: setIsInputExpanded,
    onOpenSettingsTab: handleOpenSettingsTab,
    selectedMcpIds: isIncognito ? [] : selectedMcpIds,
    onToggleMcpId: isIncognito ? () => {} : handleToggleMcpId,
    isIncognito,
  }), [
    handleSubmit,
    handleStop,
    isLoading,
    selectedModelId,
    handleModelSelect,
    handleFileUpload,
    attachments,
    removeAttachment,
    selectedImages,
    removeImage,
    selectedPDFs,
    removePDF,
    error,
    researchEnabled,
    handleToggleResearch,
    setIsInputExpanded,
    handleOpenSettingsTab,
    isIncognito,
    selectedMcpIds,
    handleToggleMcpId,
  ]);

  const isComposerExpanded = isInputExpanded
    || researchEnabled
    || attachments.length > 0
    || selectedImages.length > 0
    || selectedPDFs.length > 0;
  return (
    <>
      <ChatHeader
        isSidebarCollapsed={isSidebarCollapsed}
        setIsSidebarCollapsed={setIsSidebarCollapsed}
        isMobileSidebarOpen={isMobileSidebarOpen}
        setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        activeChatId={chatId}
        isInitialView={isInitialView}
        onSelectChat={selectChat}
        onNewChat={handleNewChat}
        onActiveChatDeleted={handleActiveChatDeleted}
        isLibraryPageActive={false}
        setIsLibraryPageActive={() => router.push('/library')}
        selectedModelId={selectedModelId}
        setSelectedModelId={handleModelSelect}
        isLoading={isLoading}
        mounted={mounted}
        isIncognito={isIncognito}
        onToggleIncognito={handleToggleIncognito}
      />
      <div
        ref={scrollContainerRef}
        className={cn(
          'flex-1 w-full transition-[padding-left] motion-layout-transition motion-reduce:transition-none h-full min-h-0',
          isSearchActive
            ? 'flex flex-col h-[calc(100vh-80px)] overflow-hidden pt-20'
            : isInitialView
              ? cn(
                  'flex flex-col items-center overflow-y-auto chat-scrollbar',
                  keyboardOffset > 0 ? 'justify-start pt-16 mt-0' : 'justify-center -mt-16 sm:-mt-24',
                )
              : 'overflow-y-auto chat-scrollbar pt-16 sm:pt-20 pb-24 sm:pb-32',
        )}
      >
        <div
          ref={columnRef}
          className={cn(
            'w-full mx-auto px-2 sm:px-4 relative',
            isSearchActive ? 'max-w-4xl h-full overflow-hidden' : 'max-w-[50rem]',
          )}
        >
          <ChatPageContent
            isSearchActive={isSearchActive}
            isInitialView={isInitialView}
            isSettingsActive={isSettingsActive}
            onSelectChat={selectChat}
            composerControls={composerControls}
            isInputExpanded={isComposerExpanded}
            keyboardOffset={keyboardOffset}
            contentRef={contentRef}
            sentinelRef={sentinelRef}
            messagesEndRef={messagesEndRef}
            isLoadingHistory={isLoadingHistory}
            isHistoryPending={!historySettled && !isInitialView && Boolean(chatId)}
            displayMessages={displayMessages}
            streamingMessage={streamingMessage}
            initialMessageCount={initialMessageCountRef.current}
            expandedThinking={expandedThinking}
            setExpandedThinking={setExpandedThinking}
            selectedModelId={selectedModelId}
            chatId={chatId}
            feedKey={feedKey}
            onBranchOff={handleBranchOff}
            isIncognito={isIncognito}
          />
        </div>
      </div>
      {!isInitialView && !isSearchActive && !isSettingsActive && (
        <ActiveChatComposer
          controls={composerControls}
          expanded={isComposerExpanded}
          keyboardOffset={keyboardOffset}
          sidebarCollapsed={isSidebarCollapsed}
          mounted={mounted}
          showScrollButton={showScrollButton}
          scrollToBottom={scrollToBottom}
        />
      )}
    </>
  );
}
