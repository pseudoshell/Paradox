"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { useSidebarContext } from '@/components/chat/SidebarContext';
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
import { useChatScroll } from './_hooks/use-chat-scroll';
import { useChatStreaming } from './_hooks/use-chat-streaming';
import type { ChatMessage, OpenSettingsTab } from './_lib/types';

export default function ChatPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useCustomToast();
  const chatId = useMemo(() => {
    if (!params?.chatId) return null;
    return Array.isArray(params.chatId) ? params.chatId[0] : params.chatId;
  }, [params?.chatId]);

  const [isIncognito, setIsIncognito] = useState(() => searchParams?.get('temp') === 'true');

  useEffect(() => {
    if (searchParams?.get('temp') === 'true') {
      setIsIncognito(true);
    }
  }, [searchParams]);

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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingMessage, setStreamingMessage] = useState<ChatMessage | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('sonar');
  const [isInitialView, setIsInitialView] = useState(() => !chatId);
  const [isInputExpanded, setIsInputExpanded] = useState(false);
  const [expandedThinking, setExpandedThinking] = useState<number[]>([]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const {
    searchEnabled,
    researchEnabled,
    searchEnabledRef,
    researchEnabledRef,
    handleToggleSearch,
    handleToggleResearch,
  } = useChatModes();
  const {
    selectedMcpIds,
    selectedMcpIdsRef,
    handleToggleMcpId,
    persistForChat,
  } = useChatIntegrations(chatId);
  const {
    selectedImages,
    selectedPDFs,
    handleFileUpload,
    removeImage,
    removePDF,
    clearAttachments,
  } = useChatAttachments({ selectedModelId, setError });
  const {
    isLoading,
    isLoadingRef,
    setIsLoadingState,
    handleStop,
    runStreaming,
    triggerTitleGeneration,
  } = useChatStreaming({
    chatId,
    searchEnabledRef,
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
  } = useChatScroll({ chatId, isInitialView, isLoadingRef });
  const {
    isLoadingHistory,
    sentinelRef,
    conversationRef,
    initialMessageCountRef,
    isNewChatCreatedRef,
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
    handleStop,
    clearAttachments,
    runStreaming,
    scrollContainerRef,
    messagesEndRef,
  });

  const displayMessages = streamingMessage
    ? [
        ...messages.filter(message => (
          message.id === undefined || String(message.id) !== String(streamingMessage.id)
        )),
        streamingMessage,
      ]
    : messages;

  useEffect(() => {
    if (messages.length + (streamingMessage ? 1 : 0) > 0 && isInitialView) {
      setIsInitialView(false);
    }
  }, [messages.length, Boolean(streamingMessage), isInitialView]);

  const selectChat = useCallback((id: string) => {
    setIsIncognito(false);
    setIsSearchActive(false);
    setIsSettingsActive(false);
    router.push(`/chat/${id}`);
  }, [router, setIsSearchActive, setIsSettingsActive]);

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
    runStreaming,
    triggerTitleGeneration,
    conversationRef,
    isNewChatCreatedRef,
    initialMessageCountRef,
    messagesEndRef,
    closeSidebarSurfaces,
    isIncognito,
  });

  const handleNewChat = useCallback(() => {
    if (isIncognito) {
      handleStop();
      clearAttachments();
      setMessages([]);
      setError(null);
      setIsInitialView(true);
      initialMessageCountRef.current = 0;
      router.push('/chat?temp=true');
      return;
    }
    actionsHandleNewChat();
  }, [isIncognito, handleStop, clearAttachments, setMessages, setError, setIsInitialView, initialMessageCountRef, router, actionsHandleNewChat]);

  const handleToggleIncognito = useCallback(() => {
    handleStop();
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

  const composerControls: ChatComposerControls = {
    handleSubmit,
    onStop: handleStop,
    isLoading,
    selectedModelId,
    onSelectModel: setSelectedModelId,
    handleFileUpload,
    selectedImages,
    removeImage,
    selectedPDFs,
    removePDF,
    error,
    searchEnabled,
    onToggleSearch: handleToggleSearch,
    researchEnabled,
    onToggleResearch: handleToggleResearch,
    onExpandedChange: setIsInputExpanded,
    onOpenSettingsTab: handleOpenSettingsTab,
    selectedMcpIds: isIncognito ? [] : selectedMcpIds,
    onToggleMcpId: isIncognito ? () => {} : handleToggleMcpId,
    isIncognito,
  };

  const isComposerExpanded = isInputExpanded
    || searchEnabled
    || researchEnabled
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
        onSelectChat={selectChat}
        onNewChat={handleNewChat}
        onActiveChatDeleted={handleActiveChatDeleted}
        isLibraryPageActive={false}
        setIsLibraryPageActive={() => router.push('/library')}
        selectedModelId={selectedModelId}
        setSelectedModelId={setSelectedModelId}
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
        <div className={cn(
          'w-full mx-auto px-2 sm:px-4 relative',
          isSearchActive ? 'max-w-4xl h-full overflow-hidden' : 'max-w-4xl',
        )}>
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
            displayMessages={displayMessages}
            streamingMessage={streamingMessage}
            initialMessageCount={initialMessageCountRef.current}
            expandedThinking={expandedThinking}
            setExpandedThinking={setExpandedThinking}
            selectedModelId={selectedModelId}
            chatId={chatId}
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
