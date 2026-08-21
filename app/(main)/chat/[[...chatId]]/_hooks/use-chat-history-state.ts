"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { listCloudMessages } from '@/lib/chats/client';
import { streamCloudRunEvents } from '@/lib/runs/client';
import { db } from '@/lib/db';

import { MODELS_REGISTRY } from '@/lib/models';
import type { ChatMessage } from '../_lib/types';

interface Options {
  chatId: string | null;
  clearAttachments: () => void;
  handleStop: () => void;
  isInitialView: boolean;
  isLoading: boolean;
  isLoadingRef: MutableRefObject<boolean>;
  messages: ChatMessage[];
  messagesEndRef: RefObject<HTMLDivElement | null>;
  runStreaming: (
    chatId: string,
    modelId: string,
    history: ChatMessage[],
    user: ChatMessage,
    assistantId: number,
  ) => Promise<void>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  setError: Dispatch<SetStateAction<string | null>>;
  setIsInitialView: Dispatch<SetStateAction<boolean>>;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setSelectedModelId: Dispatch<SetStateAction<string>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  streamingMessage: ChatMessage | null;
}

export function useChatHistoryState(options: Options) {
  const {
    chatId,
    clearAttachments,
    handleStop,
    isInitialView,
    isLoading,
    isLoadingRef,
    messages,
    messagesEndRef,
    runStreaming,
    scrollContainerRef,
    setError,
    setIsInitialView,
    setMessages,
    setSelectedModelId,
    setStreamingMessage,
    streamingMessage,
  } = options;

  const [hasMore, setHasMore] = useState(false);
  const [oldestPosition, setOldestPosition] = useState<number | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(() => {
    if (!chatId) return false;
    if (
      typeof window !== 'undefined' &&
      sessionStorage.getItem(`pending-stream-${chatId}`)
    ) {
      return false;
    }
    return true;
  });

  const isLoadingHistoryRef = useRef(isLoadingHistory);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollAnchorRef = useRef<{ id: number | string; relativeTop: number } | null>(
    null,
  );
  const conversationRef = useRef<ChatMessage[]>([]);
  const initialMessageCountRef = useRef(0);
  const isNewChatCreatedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  conversationRef.current = messages;

  const setLoadingHistory = useCallback((value: boolean) => {
    setIsLoadingHistory(value);
    isLoadingHistoryRef.current = value;
  }, []);

  // Reset state on chatId change
  useEffect(() => {
    const pendingKey = chatId ? `pending-stream-${chatId}` : '';
    const hasPending = Boolean(pendingKey && sessionStorage.getItem(pendingKey));
    if (!hasPending) handleStop();
    setMessages([]);
    setIsInitialView(!chatId);
    setLoadingHistory(Boolean(chatId && !hasPending));
    setOldestPosition(null);
    setHasMore(false);
  }, [chatId, handleStop, setIsInitialView, setLoadingHistory, setMessages]);

  // Load message timeline
  useEffect(() => {
    if (!chatId) {
      handleStop();
      setMessages([]);
      setStreamingMessage(null);
      setIsInitialView(true);
      setError(null);
      clearAttachments();
      initialMessageCountRef.current = 0;
      setLoadingHistory(false);
      return;
    }

    const pendingKey = `pending-stream-${chatId}`;
    const pendingData = sessionStorage.getItem(pendingKey);
    if (pendingData) {
      sessionStorage.removeItem(pendingKey);
      isNewChatCreatedRef.current = false;
      try {
        const { modelId, promptImages, promptMessage, promptPDFs } =
          JSON.parse(pendingData);
        const activeModelId = MODELS_REGISTRY.some(
          (model) => model.id === modelId,
        )
          ? modelId
          : 'sonar';
        setSelectedModelId(activeModelId);

        setLoadingHistory(false);
        const tempUserId = crypto.randomUUID();
        const tempAssistantId = Date.now();

        setMessages([
          {
            content: promptMessage,
            id: tempUserId,
            images: promptImages,
            pdfs: promptPDFs,
            role: 'user',
          },
        ]);
        setStreamingMessage({
          content: '',
          id: tempAssistantId,
          role: 'assistant',
        });
        setIsInitialView(false);
        initialMessageCountRef.current = 2;
        void runStreaming(
          chatId,
          activeModelId,
          [],
          {
            content: promptMessage,
            id: tempUserId,
            images: promptImages,
            pdfs: promptPDFs,
            role: 'user',
          },
          tempAssistantId,
        );
        return;

      } catch (error) {
        console.error('Failed to parse pending stream data:', error);
        setLoadingHistory(false);
      }
    }

    if (isNewChatCreatedRef.current) {
      isNewChatCreatedRef.current = false;
      setLoadingHistory(false);
      return;
    }
    if (isLoadingRef.current) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Fetch message history from cloud API
    listCloudMessages(chatId, {
      beforePosition: 'latest',
      limit: 20,
      signal: controller.signal,
    })
      .then((page) => {
        if (page.messages.length > 0) {
          const mapped: ChatMessage[] = page.messages.map((message) => ({
            content: message.content,
            id: message.id,
            position: message.position,
            role: message.role as 'assistant' | 'system' | 'tool' | 'user',
            status: message.status,
          }));

          initialMessageCountRef.current = mapped.length;
          setMessages(mapped);
          setStreamingMessage(null);
          setIsInitialView(false);
          setLoadingHistory(false);


          const lastMsg = mapped[mapped.length - 1];
          const isCompletedResearch = Boolean(
            lastMsg &&
            lastMsg.content &&
            (lastMsg.content.includes('</report>') ||
             lastMsg.content.includes('<researchTime>') ||
             (lastMsg.content.includes('<research-step') && lastMsg.content.includes('</think>') && !lastMsg.content.endsWith('</think>')))
          );

          if (
            lastMsg &&
            lastMsg.role === 'assistant' &&
            !isCompletedResearch &&
            (lastMsg.status === 'streaming' || lastMsg.status === 'accepted')
          ) {
            const checkAndResumeActiveRun = async () => {
              try {
                let runIdToStream: string | null = null;
                const sessionRunId = typeof window !== 'undefined'
                  ? sessionStorage.getItem(`active-run-${chatId}`)
                  : null;

                if (sessionRunId) {
                  const checkRes = await fetch(`/api/runs?runId=${encodeURIComponent(sessionRunId)}`);
                  const checkData = await checkRes.json();
                  if (checkData?.status === 'running' || checkData?.status === 'queued') {
                    runIdToStream = sessionRunId;
                  } else if (typeof window !== 'undefined') {
                    sessionStorage.removeItem(`active-run-${chatId}`);
                  }
                } else {
                  const checkRes = await fetch(`/api/runs?chatId=${encodeURIComponent(chatId)}`);
                  const checkData = await checkRes.json();
                  if (checkData?.data?.status === 'running' || checkData?.data?.status === 'queued') {
                    runIdToStream = checkData.data.id;
                  }
                }

                if (!runIdToStream || controller.signal.aborted) return;

                const completedMessages = mapped.slice(0, -1);
                setMessages(completedMessages);
                const initialCleanContent = (lastMsg.content || '').replace(/\n\n⚠️ Connection Error:.*$/s, '');
                setStreamingMessage({
                  id: lastMsg.id,
                  role: 'assistant',
                  content: initialCleanContent,
                });

                let accumulatedContent = '';
                await streamCloudRunEvents(runIdToStream, {
                  afterSequence: 0,
                  onEvent: (event) => {
                    if (
                      event.type === 'message.delta' &&
                      typeof event.payload?.delta === 'string'
                    ) {
                      accumulatedContent += event.payload.delta;
                      setStreamingMessage({
                        id: lastMsg.id,
                        role: 'assistant',
                        content: accumulatedContent,
                      });
                    } else if (event.type === 'run.completed') {
                      if (typeof window !== 'undefined') {
                        sessionStorage.removeItem(`active-run-${chatId}`);
                      }
                      listCloudMessages(chatId, { beforePosition: 'latest', limit: 20 })
                        .then((freshPage) => {
                          const freshMapped: ChatMessage[] = freshPage.messages.map((m) => ({
                            content: m.content,
                            id: m.id,
                            position: m.position,
                            role: m.role as 'assistant' | 'system' | 'tool' | 'user',
                            status: m.status,
                          }));
                          setMessages(freshMapped);
                          setStreamingMessage(null);
                        })
                        .catch(() => {
                          setMessages([...completedMessages, {
                            id: lastMsg.id,
                            role: 'assistant',
                            content: accumulatedContent,
                          }]);
                          setStreamingMessage(null);
                        });
                    }
                  },
                  signal: controller.signal,
                });
              } catch (err) {
                // If stream was aborted or finished, update with latest messages
                listCloudMessages(chatId, { beforePosition: 'latest', limit: 20 })
                  .then((freshPage) => {
                    const freshMapped: ChatMessage[] = freshPage.messages.map((m) => ({
                      content: m.content,
                      id: m.id,
                      position: m.position,
                      role: m.role as 'assistant' | 'system' | 'tool' | 'user',
                      status: m.status,
                    }));
                    setMessages(freshMapped);
                    setStreamingMessage(null);
                  })
                  .catch(() => {});
              }
            };

            void checkAndResumeActiveRun();
          }


          // Asynchronously mirror cloud messages to Dexie
          db.messages.bulkPut(
            mapped.map((msg, idx) => ({
              chatId,
              content: msg.content,
              createdAt: Date.now() - (mapped.length - idx) * 1000,
              role: msg.role === 'assistant' ? 'assistant' : 'user',
            })),
          ).catch(() => {});


          if (page.previousPosition !== null && mapped.length > 0) {
            setHasMore(true);
            setOldestPosition(mapped[0]?.position ?? null);
          } else {
            setHasMore(false);
          }

        } else {
          // Cloud has 0 messages: fallback to local Dexie so existing messages display
          db.messages
            .where('chatId')
            .equals(chatId)
            .reverse()
            .limit(20)
            .toArray()
            .then((stored) => {
              const ordered = stored.reverse();
              initialMessageCountRef.current = ordered.length;
              if (ordered.length > 0) {
                setMessages(
                  ordered.map((message) => ({
                    content: message.content,
                    id: message.id,
                    images: message.images,
                    pdfs: message.pdfs,
                    role: message.role,
                  })),
                );
                setIsInitialView(false);
              }
              setStreamingMessage(null);
              setLoadingHistory(false);
            })
            .catch(() => {
              setLoadingHistory(false);
            });
        }
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        console.warn(
          'Cloud message fetch failed, checking local Dexie cache:',
          error,
        );

        // Local Dexie fallback
        db.messages
          .where('chatId')
          .equals(chatId)
          .reverse()
          .limit(20)
          .toArray()
          .then((stored) => {
            const ordered = stored.reverse();
            initialMessageCountRef.current = ordered.length;
            if (ordered.length > 0) {
              setMessages(
                ordered.map((message) => ({
                  content: message.content,
                  id: message.id,
                  images: message.images,
                  pdfs: message.pdfs,
                  role: message.role,
                })),
              );
              setIsInitialView(false);
            }
            setStreamingMessage(null);
            setLoadingHistory(false);
          })
          .catch(() => {
            setLoadingHistory(false);
          });
      });


    return () => {
      controller.abort();
    };
  }, [
    chatId,
    clearAttachments,
    handleStop,
    isLoadingRef,
    runStreaming,
    setError,
    setIsInitialView,
    setLoadingHistory,
    setMessages,
    setSelectedModelId,
    setStreamingMessage,
  ]);

  // Infinite scroll upwards for older messages
  useEffect(() => {
    if (
      isInitialView ||
      messages.length === 0 ||
      !hasMore ||
      isLoadingHistory ||
      isLoading ||
      oldestPosition === null ||
      !chatId
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;

        const firstId = conversationRef.current[0]?.id ?? 0;
        const container = scrollContainerRef.current;
        const anchor = container?.querySelector(`#msg-${firstId}`);
        if (container && anchor) {
          scrollAnchorRef.current = {
            id: firstId,
            relativeTop:
              anchor.getBoundingClientRect().top -
              container.getBoundingClientRect().top,
          };
        }

        setLoadingHistory(true);
        listCloudMessages(chatId, {
          beforePosition: oldestPosition,
          limit: 20,
        })
          .then((page) => {
            const older: ChatMessage[] = page.messages.map((message) => ({
              content: message.content,
              id: message.id,
              position: message.position,
              role: message.role as 'assistant' | 'system' | 'tool' | 'user',
              status: message.status,
            }));

            if (older.length > 0) {
              setMessages((prev) => [...older, ...prev]);
              setOldestPosition(older[0]?.position ?? null);
              setHasMore(page.previousPosition !== null);
            } else {
              setHasMore(false);
            }
          })
          .finally(() => {
            setLoadingHistory(false);
          });
      },
      { threshold: 0.1 },
    );

    const sentinel = sentinelRef.current;
    if (sentinel) observer.observe(sentinel);
    return () => {
      if (sentinel) observer.unobserve(sentinel);
    };
  }, [
    chatId,
    hasMore,
    isInitialView,
    isLoading,
    isLoadingHistory,
    messages.length,
    oldestPosition,
    scrollContainerRef,
    setLoadingHistory,
    setMessages,
  ]);

  // Scroll anchor maintenance
  useLayoutEffect(() => {
    const saved = scrollAnchorRef.current;
    if (!saved) return;
    const container = scrollContainerRef.current;
    const anchor = container?.querySelector(`#msg-${saved.id}`);
    if (container && anchor) {
      container.scrollTop +=
        anchor.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        saved.relativeTop;
    }
    scrollAnchorRef.current = null;
  }, [isLoadingHistory, messages.length, scrollContainerRef]);

  // Auto-scroll on initial message load
  useEffect(() => {
    if (messages.length + (streamingMessage ? 1 : 0) === 1) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, Boolean(streamingMessage), messagesEndRef]);

  return {
    conversationRef,
    initialMessageCountRef,
    isLoadingHistory,
    isNewChatCreatedRef,
    sentinelRef,
  };
}
