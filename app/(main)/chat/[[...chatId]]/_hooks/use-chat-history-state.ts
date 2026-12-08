"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { listCloudMessages, CloudChatApiError } from '@/lib/chats/client';
import { reconcileActiveUserMessage, readStoredActiveTurnUserMessage } from '@/lib/chats/active-turn-restore';
import { streamCloudRunEvents } from '@/lib/runs/client';
import Dexie from 'dexie';
import { db } from '@/lib/db';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';
import { syncChatArtifactsFromCloud } from '@/lib/artifacts/client';

import { DEFAULT_MODEL_ID, MODELS_REGISTRY } from '@/lib/models';
import type { SidebarChatSession } from '@/components/chat/sidebar/types';
import {
  chatMemoryCache,
  getChatMemoryCache,
  getFreshChatMemory,
  isChatHistoryCompleteAndFresh,
  getChatModelId,
  getChatModelSelection,
  getSidebarChatMetadata,
  setChatMemoryCache,
  setSidebarChatModel,
  deleteChatMemoryCache,
} from '@/lib/chats/memory-cache';
import type { AttachmentDescriptor } from '@/lib/attachments/types';
import { latestAssistantModel, resolveChatModelId, shouldAdoptMetadataModel } from '@/lib/chats/model-selection';
import type { ChatMessage } from '../_lib/types';

// Enough cached rows to paint a full viewport while the authoritative page loads.
const CACHED_PRIME_LIMIT = 40;

interface Options {
  chatId: string | null;
  clearAttachments: () => void;
  handleStop: () => void;
  isIncognito?: boolean;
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
  isNewChatCreatedRef: MutableRefObject<boolean>;
  initialMessageCountRef?: MutableRefObject<number>;
}

function deduplicateConsecutiveAssistantMessages<T extends { id?: string | number; position?: number; role?: string; content?: string }>(
  messages: T[],
): T[] {
  const result: T[] = [];
  const seenIds = new Set<string>();
  const seenPositions = new Set<number>();

  for (const msg of messages) {
    const idKey = msg.id != null ? String(msg.id) : null;
    const hasValidPos = typeof msg.position === 'number';

    if (idKey && seenIds.has(idKey)) {
      continue;
    }

    if (hasValidPos && seenPositions.has(msg.position!)) {
      continue;
    }

    const prev = result[result.length - 1];
    if (prev) {
      if (prev.id && msg.id && prev.id === msg.id) {
        continue;
      }
      if (
        prev.role === 'assistant' &&
        msg.role === 'assistant' &&
        (prev.content || '').trim() === (msg.content || '').trim()
      ) {
        continue;
      }
    }

    if (idKey) seenIds.add(idKey);
    if (hasValidPos) seenPositions.add(msg.position!);
    result.push(msg);
  }
  return result;
}

function isRealModelId(val?: string | null): val is string {
  return Boolean(
    val &&
    val !== 'chat' &&
    val !== 'search' &&
    val !== 'research' &&
    MODELS_REGISTRY.some((m) => m.id === val),
  );
}

export function useChatHistoryState(options: Options) {
  const {
    chatId,
    clearAttachments,
    handleStop,
    isIncognito = false,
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
    isNewChatCreatedRef,
  } = options;

  const [hasMore, setHasMore] = useState(false);
  const [historySettled, setHistorySettled] = useState(false);
  const [oldestPosition, setOldestPosition] = useState<number | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(() => {
    if (!chatId || isIncognito) return false;
    if (
      typeof window !== 'undefined' &&
      sessionStorage.getItem(`pending-stream-${chatId}`)
    ) {
      return false;
    }
    const freshMem = getFreshChatMemory(chatId);
    if (freshMem) return false;
    return true;
  });

  const isLoadingHistoryRef = useRef(isLoadingHistory);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollAnchorRef = useRef<{ id: number | string; relativeTop: number } | null>(
    null,
  );
  const conversationRef = useRef<ChatMessage[]>([]);
  const localInitialMessageCountRef = useRef(0);
  const initialMessageCountRef = options.initialMessageCountRef ?? localInitialMessageCountRef;
  const abortControllerRef = useRef<AbortController | null>(null);

  conversationRef.current = messages;

  const setLoadingHistory = useCallback((value: boolean) => {
    setIsLoadingHistory(value);
    isLoadingHistoryRef.current = value;
  }, []);

  // Leaving the chat cancels its in-flight history request instead of letting
  // it resolve into a component that no longer exists.
  useEffect(() => () => {
    abortControllerRef.current?.abort();
  }, []);

  // Shared by pagination and authoritative reloads: remember which message is
  // at the top of the viewport so a list replacement can keep it there.
  const captureVisibleAnchor = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top;
    const rows = container.querySelectorAll('[id^="msg-"]');
    for (const row of Array.from(rows)) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= containerTop) continue;
      const rawId = (row.id || '').slice(4);
      if (!rawId) return;
      scrollAnchorRef.current = {
        id: /^\d+$/.test(rawId) ? Number(rawId) : rawId,
        relativeTop: rect.top - containerTop,
      };
      return;
    }
  }, [scrollContainerRef]);

  // Switch or reset state on chatId change
  useEffect(() => {
    if (!chatId || isIncognito) {
      handleStop();
      setMessages([]);
      setIsInitialView(true);
      setLoadingHistory(false);
      setOldestPosition(null);
      setHasMore(false);
      setHistorySettled(true);
      return;
    }

    if (isNewChatCreatedRef.current) {
      setLoadingHistory(false);
      setHistorySettled(true);
      return;
    }

    const pendingKey = `pending-stream-${chatId}`;
    const hasPending = Boolean(sessionStorage.getItem(pendingKey));
    const activeTurnKey = `paradox:active-turn:${chatId}`;
    const hasActiveTurn = typeof window !== 'undefined' && Boolean(sessionStorage.getItem(activeTurnKey));

    if (!hasPending && !hasActiveTurn) handleStop();

    // Check in-memory session cache for verified, complete, zero-flicker restoration
    const freshMem = getFreshChatMemory(chatId);
    if (freshMem) {
      const sidebarMeta = getSidebarChatMetadata(chatId);
      const targetModel = getChatModelId(chatId);
      if (targetModel) {
        setSelectedModelId(targetModel);
      }
      initialMessageCountRef.current = freshMem.messages.length;
      setMessages(freshMem.messages);
      setHasMore(freshMem.hasMore);
      setOldestPosition(freshMem.oldestPosition);
      setIsInitialView(false);
      setLoadingHistory(false);
      setHistorySettled(true);
      return;
    }

    setHistorySettled(false);
    setOldestPosition(null);
    setHasMore(false);
    setIsInitialView(false);
    setLoadingHistory(!hasPending && !hasActiveTurn);
  }, [chatId, handleStop, isIncognito, isNewChatCreatedRef, setIsInitialView, setLoadingHistory, setMessages]);

  // Load message timeline
  useEffect(() => {
    if (!chatId || isIncognito) {
      handleStop();
      setMessages([]);
      setStreamingMessage(null);
      setIsInitialView(true);
      setError(null);
      clearAttachments();
      initialMessageCountRef.current = 0;
      setLoadingHistory(false);
      setHistorySettled(true);
      return;
    }

    if (isNewChatCreatedRef.current) {
      isNewChatCreatedRef.current = false;
      setLoadingHistory(false);
      setHistorySettled(true);
      return;
    }

    setError(null);

    const pendingKey = `pending-stream-${chatId}`;
    const pendingData = sessionStorage.getItem(pendingKey);
    if (pendingData) {
      sessionStorage.removeItem(pendingKey);
      try {
        const { modelId, promptImages, promptMessage, promptPDFs, promptAttachments } =
          JSON.parse(pendingData);
        const activeModelId = MODELS_REGISTRY.some(
          (model) => model.id === modelId,
        )
          ? modelId
          : DEFAULT_MODEL_ID;
        setSelectedModelId(activeModelId);

        setLoadingHistory(false);
        setHistorySettled(true);
        const tempUserId = crypto.randomUUID();
        const tempAssistantId = Date.now();

        setMessages([
          {
            content: promptMessage,
            id: tempUserId,
            images: promptImages,
            pdfs: promptPDFs,
            attachments: promptAttachments,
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
            attachments: promptAttachments,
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
    if (isLoadingRef.current) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // 1. Anti-stale cache priming:
    // Only check local Dexie cache if the chat is not already displayed from RAM
    const sidebarMeta = getSidebarChatMetadata(chatId);
    const validSidebarModel = isRealModelId(sidebarMeta?.modelId) ? sidebarMeta.modelId : null;
    const selectedModel = getChatModelSelection(chatId);
    const usedModel = latestAssistantModel(conversationRef.current);
    if (isRealModelId(selectedModel)) {
      // Someone picked a model for this chat in this browser. Sidebar metadata
      // and the Dexie row can both still hold the model the chat was created
      // with, so they get brought up to the pick instead of overwriting it.
      setSelectedModelId(selectedModel);
      if (validSidebarModel !== selectedModel) {
        setSidebarChatModel(chatId, selectedModel);
      }
      db.chats.update(chatId, { modelMode: selectedModel }).catch(() => {});
    } else if (usedModel) {
      // Nothing was picked in this browser, so the chat is on whatever its
      // last answer ran on. That is what a second device should see too: the
      // chats row is not rewritten by every persistence path, but each
      // assistant message records its own model.
      setSelectedModelId(usedModel);
      if (validSidebarModel !== usedModel) {
        setSidebarChatModel(chatId, usedModel);
      }
    } else {
      if (validSidebarModel) {
        setSelectedModelId(validSidebarModel);
      }
      db.chats.get(chatId).then((c) => {
        const validDexieModel = isRealModelId(c?.modelMode) ? c.modelMode : null;
        if (validDexieModel && shouldAdoptMetadataModel(getChatModelSelection(chatId), validDexieModel)) {
          setSelectedModelId(validDexieModel);
        } else if (validSidebarModel && c) {
          // Self-heal corrupted Dexie record:
          db.chats.update(chatId, { modelMode: validSidebarModel }).catch(() => {});
        }
      }).catch(() => {});
    }

    if (isLoadingHistoryRef.current) {
      db.chats.get(chatId).then((localChat) => {
        if (!localChat || controller.signal.aborted || !isLoadingHistoryRef.current) return;

        db.messages
          .where('[chatId+createdAt]')
          .between([chatId, Dexie.minKey], [chatId, Dexie.maxKey])
          .reverse()
          .limit(CACHED_PRIME_LIMIT)
          .toArray()
          .then((recent) => {
            const cached = recent.reverse();
            if (
              !controller.signal.aborted &&
              cached.length > 0 &&
              isLoadingHistoryRef.current
            ) {
              const mappedCached: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
                cached.map((m, i) => ({
                  content: m.content,
                  id: (m as any).cloudId || m.id,
                  images: m.images,
                  pdfs: m.pdfs,
                  position: i,
                  role: m.role,
                  attachments: (m as any).attachments,
                  model: m.model,
                })),
              );

              // Strict completeness and freshness guard:
              // If there is an active turn, the trailing user query is legitimately in-flight awaiting its assistant stream.
              // Otherwise, never prime query pills alone or stale cache.
              const hasActiveTurn = typeof window !== 'undefined' && (
                Boolean(sessionStorage.getItem(`paradox:active-turn:${chatId}`)) ||
                Boolean(sessionStorage.getItem(`paradox:active-turn-user-message:${chatId}`))
              );
              if (!hasActiveTurn && !isChatHistoryCompleteAndFresh(chatId, mappedCached, localChat?.cloudUpdatedAt, sidebarMeta, { allowActiveTurn: hasActiveTurn })) {
                return;
              }

              initialMessageCountRef.current = mappedCached.length;
              setMessages(mappedCached);
              setIsInitialView(false);
              setLoadingHistory(false);
              setHistorySettled(true);
              const resolvedModelId =
                (isRealModelId(sidebarMeta?.modelId) ? sidebarMeta.modelId : undefined) ||
                (isRealModelId(localChat?.modelMode) ? localChat.modelMode : undefined);
              setChatMemoryCache(chatId, {
                messages: mappedCached,
                cloudUpdatedAt: String(localChat?.cloudUpdatedAt ?? sidebarMeta?.updatedAt ?? ''),
                hasMore: false,
                oldestPosition: null,
                modelId: resolvedModelId,
              });
            }
          })
          .catch(() => {});
      }).catch(() => {});
    }

    const requestGeneration = getAuthGeneration();

    // 2. Fetch authoritative message history from cloud API
    listCloudMessages(chatId, {
      beforePosition: 'latest',
      limit: 20,
      signal: controller.signal,
    })
      .then(async (page) => {
        if (!isCurrentAuthGeneration(requestGeneration) || controller.signal.aborted) {
          return;
        }

        if (page.messages.length > 0) {
          let mapped: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
            page.messages.map((message) => ({
              content: message.content,
              id: message.id,
              position: message.position,
              role: message.role as 'assistant' | 'system' | 'tool' | 'user',
              status: message.status,
              attachments: message.attachmentDescriptors as unknown as AttachmentDescriptor[],
              model: message.modelId || undefined,
            })),
          );

          // Healing guard: If cloud history starts with an assistant response (orphaned position 0),
          // recover the initiating user prompt from local Dexie storage so the query pill is never lost.
          if (mapped.length > 0 && mapped[0].role === 'assistant') {
            try {
              const localUserMsg = await db.messages
                .where('[chatId+createdAt]')
                .between([chatId, Dexie.minKey], [chatId, Dexie.maxKey])
                .filter((m) => m.role === 'user')
                .first();

              if (localUserMsg && localUserMsg.content && localUserMsg.content.trim().length > 0) {
                const alreadyPresent = mapped.some(
                  (m) => m.role === 'user' && m.content.trim() === localUserMsg.content.trim(),
                );
                if (!alreadyPresent) {
                  mapped.unshift({
                    content: localUserMsg.content,
                    id: (localUserMsg as any).cloudId || localUserMsg.id || 'recovered-turn-0',
                    position: 0,
                    role: 'user',
                    attachments: (localUserMsg as any).attachments,
                    images: localUserMsg.images,
                    pdfs: localUserMsg.pdfs,
                    model: localUserMsg.model,
                  });
                }
              }
            } catch (healErr) {
              console.warn('[useChatHistoryState] Local healing check completed with warning:', healErr);
            }
          }

          const hasAssistantInCloud = mapped.some((m) => m.role === 'assistant');
          const currentHasAssistant = conversationRef.current.some((m) => m.role === 'assistant');
          const hasActiveTurn = typeof window !== 'undefined' && (
            Boolean(sessionStorage.getItem(`paradox:active-turn:${chatId}`)) ||
            Boolean(sessionStorage.getItem(`paradox:active-turn-user-message:${chatId}`))
          );

          // If cloud only returned user queries while local state already has assistant messages,
          // NEVER downgrade messages to user-only pills.
          const shouldPreserveLocalAssistant = !hasAssistantInCloud && currentHasAssistant;

          if (!shouldPreserveLocalAssistant) {
            // Guard against wiping out cached or Dexie assistant messages if cloud returns only user queries
            if (!hasAssistantInCloud) {
              if (hasActiveTurn) {
                // In an active turn, cloud only returning user queries is expected because the assistant response
                // is actively generating and streaming via Redis. We must NOT discard the in-flight user message!
                const trailingLocal = conversationRef.current[conversationRef.current.length - 1];
                const mergedWithLocal = reconcileActiveUserMessage(
                  mapped,
                  trailingLocal?.role === 'user'
                    ? trailingLocal
                    : readStoredActiveTurnUserMessage<ChatMessage>(chatId),
                );
                setMessages(mergedWithLocal);
                setIsInitialView(false);
                setLoadingHistory(false);
                return;
              }

              const cachedMessages = chatMemoryCache.get(chatId)?.messages;
              const cachedHasAssistant = cachedMessages?.some((m) => m.role === 'assistant');
              if (cachedHasAssistant && cachedMessages) {
                // Restore from RAM cache
                setMessages(cachedMessages);
                setIsInitialView(false);
                setLoadingHistory(false);
                return;
              }
              // Check Dexie
              db.messages.where('[chatId+createdAt]').between([chatId, Dexie.minKey], [chatId, Dexie.maxKey]).reverse().limit(CACHED_PRIME_LIMIT).toArray().then((recent) => {
                const localMsgs = recent.reverse();
                if (localMsgs.some((m) => m.role === 'assistant' && m.content && m.content.trim().length > 0)) {
                  const mappedLocal: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
                    localMsgs.map((m, i) => ({
                      content: m.content,
                      id: (m as any).cloudId || m.id,
                      images: m.images,
                      pdfs: m.pdfs,
                      position: i,
                      role: m.role,
                      attachments: (m as any).attachments,
                      model: m.model,
                    })),
                  );
                  setMessages(mappedLocal);
                  setIsInitialView(false);
                  setLoadingHistory(false);
                }
              }).catch(() => {});
              return;
            }

            // If an active turn is in-flight, ensure any trailing user prompt in local state or sessionStorage is not truncated by cloud.
            // Idempotent by construction, so it is safe even if the auto-resume hook restored the same pill first.
            if (hasActiveTurn) {
              const trailingLocal = conversationRef.current[conversationRef.current.length - 1];
              const activeUser = trailingLocal?.role === 'user'
                ? trailingLocal
                : readStoredActiveTurnUserMessage<ChatMessage>(chatId);
              mapped = reconcileActiveUserMessage(mapped, activeUser);
            }

            const isContentOrLengthChanged =
              mapped.length !== conversationRef.current.length ||
              mapped.some((msg, i) => {
                const curr = conversationRef.current[i];
                return (
                  !curr ||
                  curr.content !== msg.content ||
                  curr.status !== msg.status ||
                  curr.role !== msg.role
                );
              });

            const hasAnyDiff =
              isContentOrLengthChanged ||
              mapped.some((msg, i) => {
                const curr = conversationRef.current[i];
                return !curr || curr.id !== msg.id || curr.model !== msg.model;
              });

            if (hasAnyDiff) {
              if (isContentOrLengthChanged) {
                initialMessageCountRef.current = mapped.length;
              }
              // A reader parked mid-transcript keeps their place when the
              // authoritative page swaps the list under them. Someone sitting
              // at the bottom is following the turn, so they stay there.
              const container = scrollContainerRef.current;
              if (container && container.scrollHeight - container.scrollTop - container.clientHeight > 24) {
                captureVisibleAnchor();
              }
              setMessages(mapped);
            }
          }

          if (hasAssistantInCloud || !hasActiveTurn) {
            setStreamingMessage(null);
          }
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

          const sessionRunId = typeof window !== 'undefined'
            ? sessionStorage.getItem(`active-run-${chatId}`)
            : null;

          if (
            lastMsg &&
            lastMsg.role === 'assistant' &&
            !isCompletedResearch &&
            (lastMsg.status === 'streaming' || (lastMsg.status === 'accepted' && Boolean(sessionRunId)))
          ) {
            const checkAndResumeActiveRun = async () => {
              const resumeGeneration = getAuthGeneration();
              try {
                let runIdToStream: string | null = null;

                if (sessionRunId) {
                  const checkRes = await fetch(`/api/runs?runId=${encodeURIComponent(sessionRunId)}`);
                  if (!checkRes.ok || !isCurrentAuthGeneration(resumeGeneration) || controller.signal.aborted) return;
                  const checkData = await checkRes.json();
                  if (!isCurrentAuthGeneration(resumeGeneration) || controller.signal.aborted) return;
                  if (checkData?.status === 'running' || checkData?.status === 'queued') {
                    runIdToStream = sessionRunId;
                  } else if (typeof window !== 'undefined') {
                    sessionStorage.removeItem(`active-run-${chatId}`);
                  }
                } else {
                  const checkRes = await fetch(`/api/runs?chatId=${encodeURIComponent(chatId)}`);
                  if (!checkRes.ok || !isCurrentAuthGeneration(resumeGeneration) || controller.signal.aborted) return;
                  const checkData = await checkRes.json();
                  if (!isCurrentAuthGeneration(resumeGeneration) || controller.signal.aborted) return;
                  if (checkData?.data?.status === 'running' || checkData?.data?.status === 'queued') {
                    runIdToStream = checkData.data.id;
                  }
                }

                if (!isCurrentAuthGeneration(resumeGeneration) || !runIdToStream || controller.signal.aborted) return;

                const completedMessages = mapped.slice(0, -1);
                setMessages(completedMessages);
                const initialCleanContent = (lastMsg.content || '').replace(/\n\n⚠️ (Connection Error|Error|An error occurred):.*$/s, '');
                setStreamingMessage({
                  id: lastMsg.id,
                  role: 'assistant',
                  content: initialCleanContent,
                });

                let accumulatedContent = '';
                await streamCloudRunEvents(runIdToStream, {
                  afterSequence: 0,
                  onEvent: (event) => {
                    if (!isCurrentAuthGeneration(resumeGeneration)) {
                      return;
                    }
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
                          if (!isCurrentAuthGeneration(resumeGeneration)) {
                            return;
                          }
                          const freshMapped: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
                            freshPage.messages.map((m) => ({
                              content: m.content,
                              id: m.id,
                              position: m.position,
                              role: m.role as 'assistant' | 'system' | 'tool' | 'user',
                              status: m.status,
                              attachments: m.attachmentDescriptors as unknown as AttachmentDescriptor[],
                              model: m.modelId || undefined,
                            })),
                          );
                          setMessages(freshMapped);
                          setStreamingMessage(null);
                        })
                        .catch(() => {
                          if (!isCurrentAuthGeneration(resumeGeneration)) {
                            return;
                          }
                          setMessages(
                            deduplicateConsecutiveAssistantMessages([
                              ...completedMessages,
                              {
                                id: lastMsg.id,
                                role: 'assistant',
                                content: accumulatedContent,
                              },
                            ]),
                          );
                          setStreamingMessage(null);
                        });
                    }
                  },
                  signal: controller.signal,
                });
              } catch (err) {
                if (!isCurrentAuthGeneration(resumeGeneration)) return;
                // If stream was aborted or finished, update with latest messages
                listCloudMessages(chatId, { beforePosition: 'latest', limit: 20 })
                  .then((freshPage) => {
                    if (!isCurrentAuthGeneration(resumeGeneration)) return;
                    const freshMapped: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
                      freshPage.messages.map((m) => ({
                        content: m.content,
                        id: m.id,
                        position: m.position,
                        role: m.role as 'assistant' | 'system' | 'tool' | 'user',
                        status: m.status,
                        attachments: m.attachmentDescriptors as unknown as AttachmentDescriptor[],
                        model: m.modelId || undefined,
                      })),
                    );
                    setMessages(freshMapped);
                    setStreamingMessage(null);
                  })
                  .catch(() => {
                    // The refetch failed, so the turn cannot be shown as live any
                    // more; releasing the slot stops the caret from blinking under
                    // an answer that will never advance.
                    setStreamingMessage(null);
                  });
              }
            };

            void checkAndResumeActiveRun();
          }


          // Atomically mirror cloud messages to Dexie with strict freshness timestamp
          const lastCloudMsg = page.messages[page.messages.length - 1];
          const authoritativeUpdatedAt = String(
            sidebarMeta?.updatedAt ??
            lastCloudMsg?.updatedAt ??
            lastCloudMsg?.createdAt ??
            new Date().toISOString()
          );

          if (!shouldPreserveLocalAssistant) {
            db.transaction('rw', [db.messages, db.chats], async () => {
              if (!isCurrentAuthGeneration(requestGeneration)) return;
              await db.messages.where('chatId').equals(chatId).delete();
              if (!isCurrentAuthGeneration(requestGeneration)) return;
              const deduplicatedCloudMsgs = deduplicateConsecutiveAssistantMessages(page.messages);
              await db.messages.bulkAdd(
                deduplicatedCloudMsgs.map((msg, idx) => {
                  const parsedTime = msg.createdAt ? new Date(msg.createdAt).getTime() : NaN;
                  const createdAt = Number.isNaN(parsedTime)
                    ? Date.now() - (deduplicatedCloudMsgs.length - idx) * 1000
                    : parsedTime;
                  return {
                    chatId,
                    content: msg.content,
                    createdAt,
                    role: msg.role === 'assistant' ? 'assistant' : 'user',
                    attachments: msg.attachmentDescriptors,
                    model: msg.modelId || undefined,
                    cloudId: msg.id,
                  };
                }),
              );
              if (!isCurrentAuthGeneration(requestGeneration)) return;
              const existingChat = await db.chats.get(chatId);
              if (!isCurrentAuthGeneration(requestGeneration)) return;
              const resolvedModel = resolveChatModelId({
                selection: getChatModelSelection(chatId),
                memoryModel: existingChat?.modelMode,
                sidebarModel: sidebarMeta?.modelId,
              }) ?? DEFAULT_MODEL_ID;

              await db.chats.put({
                ...(existingChat ?? {}),
                id: chatId,
                title: sidebarMeta?.title ?? existingChat?.title ?? 'Chat',
                modelMode: resolvedModel,
                createdAt: existingChat?.createdAt ?? Date.now(),
                updatedAt: Date.now(),
                cloudUpdatedAt: authoritativeUpdatedAt,
                lastSyncedAt: Date.now(),
              });
            }).catch((syncErr) => {
              console.warn('Failed to mirror cloud messages to Dexie:', syncErr);
            });
          } else {
            db.chats.get(chatId).then((existingChat) => {
              if (!isCurrentAuthGeneration(requestGeneration)) return;
              const resolvedModel = resolveChatModelId({
                selection: getChatModelSelection(chatId),
                memoryModel: existingChat?.modelMode,
                sidebarModel: sidebarMeta?.modelId,
              }) ?? DEFAULT_MODEL_ID;

              return db.chats.put({
                ...(existingChat ?? {}),
                id: chatId,
                title: sidebarMeta?.title ?? existingChat?.title ?? 'Chat',
                modelMode: resolvedModel,
                createdAt: existingChat?.createdAt ?? Date.now(),
                updatedAt: Date.now(),
                cloudUpdatedAt: authoritativeUpdatedAt,
                lastSyncedAt: Date.now(),
              });
            }).catch(() => {});
          }

          // Hydrate conversation artifacts from cloud into Dexie
          void syncChatArtifactsFromCloud(chatId, requestGeneration, controller.signal);

          const hasMoreMsgs = page.previousPosition !== null && mapped.length > 0;
          const oldestPos = mapped[0]?.position ?? null;
          if (hasMoreMsgs) {
            setHasMore(true);
            setOldestPosition(oldestPos);
          } else {
            setHasMore(false);
          }

          // Update memory cache with fresh authoritative cloud data
          if (!shouldPreserveLocalAssistant && hasAssistantInCloud) {
            const resolvedModelId =
              (isRealModelId(sidebarMeta?.modelId) ? sidebarMeta.modelId : undefined) ||
              chatMemoryCache.get(chatId)?.modelId;

            setChatMemoryCache(chatId, {
              messages: mapped,
              cloudUpdatedAt: authoritativeUpdatedAt,
              hasMore: hasMoreMsgs,
              oldestPosition: oldestPos,
              modelId: resolvedModelId,
            });
          }

        } else {
          // Server-authoritative empty timeline: render empty state. Local
          // cache rows are never promoted to history the server does not have.
          setMessages([]);
          setStreamingMessage(null);
          setIsInitialView(true);
          setLoadingHistory(false);
          chatMemoryCache.delete(chatId);

          // Clean up any stale Dexie data for this chat
          db.transaction('rw', [db.messages, db.chats], async () => {
            await db.messages.where('chatId').equals(chatId).delete();
            await db.chats.delete(chatId);
          }).catch(() => {});
        }
      })
      .catch((error) => {
        const isAbort =
          (error instanceof DOMException && error.name === 'AbortError') ||
          error?.name === 'AbortError' ||
          error?.message === 'Aborted' ||
          String(error?.message || '').toLowerCase().includes('abort');
        if (isAbort) return;
        if (!isCurrentAuthGeneration(requestGeneration)) return;
        setHistorySettled(true);

        const status = error instanceof CloudChatApiError ? error.status : (error as any)?.status;
        const isAuthOrNotFoundError = status === 401 || status === 403 || status === 404;

        if (isAuthOrNotFoundError) {
          // Security boundary: authorization and not-found errors must NEVER fall back to local Dexie.
          setMessages([]);
          setStreamingMessage(null);
          setIsInitialView(true);
          setLoadingHistory(false);
          setError(status === 403 ? 'You do not have permission to access this chat.' : 'Chat not found.');
          chatMemoryCache.delete(chatId);
          db.transaction('rw', [db.messages, db.chats], async () => {
            await db.messages.where('chatId').equals(chatId).delete();
            await db.chats.delete(chatId);
          }).catch(() => {});
          return;
        }

        // Offline transport fallback: ONLY if genuinely offline and verified against sidebar metadata
        if (typeof navigator !== 'undefined' && !navigator.onLine && sidebarMeta?.updatedAt) {
          db.chats.get(chatId).then((localChat) => {
            if (
              localChat?.cloudUpdatedAt &&
              String(localChat.cloudUpdatedAt) === String(sidebarMeta.updatedAt)
            ) {
              db.messages
                .where('chatId')
                .equals(chatId)
                .sortBy('createdAt')
                .then((stored) => {
                  if (!isCurrentAuthGeneration(requestGeneration)) return;
                  initialMessageCountRef.current = stored.length;
                  if (stored.length > 0) {
                    setMessages(
                      deduplicateConsecutiveAssistantMessages(
                        stored.map((message, idx) => ({
                          content: message.content,
                          id: (message as any).cloudId || message.id,
                          images: message.images,
                          pdfs: message.pdfs,
                          position: idx,
                          role: message.role,
                          attachments: (message as any).attachments,
                        })),
                      ),
                    );
                    setIsInitialView(false);
                  }
                  setStreamingMessage(null);
                  setLoadingHistory(false);
                })
                .catch(() => {
                  setLoadingHistory(false);
                });
            } else {
              setLoadingHistory(false);
            }
          }).catch(() => {
            setLoadingHistory(false);
          });
          return;
        }

        setLoadingHistory(false);
      })
      .finally(() => {
        // A superseded request (chat switch) leaves the new chat's own load to
        // settle; anything else ends the skeleton exactly when data lands.
        if (!controller.signal.aborted) setHistorySettled(true);
      });


    return () => {
      controller.abort();
    };
  }, [
    chatId,
    clearAttachments,
    handleStop,
    isIncognito,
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
      !chatId ||
      isIncognito
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;

        const container = scrollContainerRef.current;
        if (!container) return;

        // Guard against false triggering on initial mount or when anchored near bottom:
        // Only trigger older message pagination if container actually has overflow AND user is near top (< 200px)
        const hasScrollOverflow = container.scrollHeight > container.clientHeight + 40;
        if (hasScrollOverflow && container.scrollTop > 200) {
          return;
        }

        captureVisibleAnchor();

        setLoadingHistory(true);
        const paginationGeneration = getAuthGeneration();
        listCloudMessages(chatId, {
          beforePosition: oldestPosition,
          limit: 20,
        })
          .then((page) => {
            if (!isCurrentAuthGeneration(paginationGeneration)) {
              return;
            }
            const older: ChatMessage[] = deduplicateConsecutiveAssistantMessages(
              page.messages.map((message) => ({
                content: message.content,
                id: message.id,
                position: message.position,
                role: message.role as 'assistant' | 'system' | 'tool' | 'user',
                status: message.status,
                attachments: message.attachmentDescriptors as unknown as AttachmentDescriptor[],
              })),
            );

            if (older.length > 0) {
              setMessages((prev) => deduplicateConsecutiveAssistantMessages([...older, ...prev]));
              setOldestPosition(older[0]?.position ?? null);
              setHasMore(page.previousPosition !== null);
            } else {
              setHasMore(false);
            }
          })
          .finally(() => {
            if (isCurrentAuthGeneration(paginationGeneration)) {
              setLoadingHistory(false);
            }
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
    isIncognito,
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
  }, [messages, scrollContainerRef]);

  // The newest answer is the best evidence of which model a chat is on when
  // this browser has no pick of its own (fresh install, private window, or a
  // device that never touched the chat). Freshly loaded history settles it.
  useEffect(() => {
    if (!chatId || isIncognito || isLoadingRef.current) return;
    const usedModel = latestAssistantModel(messages);
    if (!usedModel) return;
    const selection = getChatModelSelection(chatId);
    if (isRealModelId(selection)) return;
    setSelectedModelId((previous) => (previous === usedModel ? previous : usedModel));
    if (getSidebarChatMetadata(chatId)?.modelId !== usedModel) {
      setSidebarChatModel(chatId, usedModel);
    }
  }, [chatId, isIncognito, isLoadingRef, messages, setSelectedModelId]);

  // Maintain in-memory session cache for active chat conversations
  useEffect(() => {
    if (chatId && messages.length > 0) {
      const existing = chatMemoryCache.get(chatId);
      const sidebarMeta = getSidebarChatMetadata(chatId);
      const resolvedModelId =
        existing?.modelId ||
        (isRealModelId(sidebarMeta?.modelId) ? sidebarMeta.modelId : undefined);

      setChatMemoryCache(chatId, {
        messages,
        cloudUpdatedAt: existing?.cloudUpdatedAt ?? (sidebarMeta?.updatedAt != null ? String(sidebarMeta.updatedAt) : undefined),
        hasMore: existing?.hasMore ?? hasMore,
        oldestPosition: existing?.oldestPosition ?? oldestPosition,
        modelId: resolvedModelId,
      });
    }
  }, [chatId, messages, hasMore, oldestPosition]);

  return {
    conversationRef,
    historySettled,
    initialMessageCountRef,
    isLoadingHistory,
    isNewChatCreatedRef,
    sentinelRef,
  };
}
