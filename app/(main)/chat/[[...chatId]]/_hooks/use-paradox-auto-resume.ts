"use client";

import { useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
  CHAT_STREAM_PROTOCOL,
  ChatStreamDecoder,
} from '@/lib/streaming/chat-stream-protocol';
import { appendCloudMessage } from '@/lib/chats/client';
import { setChatMemoryCache } from '@/lib/chats/memory-cache';
import { reconcileActiveUserMessage, readStoredActiveTurnUserMessage } from '@/lib/chats/active-turn-restore';
import { isPageUnloading } from '@/lib/client-unload';
import { ensureArtifactReferences } from '@/lib/artifacts/reference';
import type { ArtifactStreamEvent } from '@/lib/artifacts/stream';
import { createArtifactStreamProjector } from '@/lib/artifacts/stream-projector';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import { db } from '@/lib/db';
import type { ChatMessage } from '../_lib/types';

interface UseParadoxAutoResumeOptions {
  chatId: string | null;
  isIncognito?: boolean;
  messages: ChatMessage[];
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  setIsLoadingState: (loading: boolean) => void;
  isLoadingRef?: MutableRefObject<boolean>;
  isNewChatCreatedRef?: MutableRefObject<boolean>;
  setSelectedModelId?: Dispatch<SetStateAction<string>> | ((model: string) => void);
}

export function useParadoxAutoResume({
  chatId,
  isIncognito = false,
  messages,
  setMessages,
  setStreamingMessage,
  setIsLoadingState,
  isLoadingRef,
  isNewChatCreatedRef,
  setSelectedModelId,
}: UseParadoxAutoResumeOptions) {
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const lastReceivedSequenceRef = useRef<number>(-1);
  useEffect(() => {
    lastReceivedSequenceRef.current = -1;
  }, [chatId]);

  // Track attempted chat IDs to avoid duplicate attempts for the same chat during a single view
  const attemptedChatIdsRef = useRef<Set<string>>(new Set());

  // If active turn changes or is cleared, update tracking
  useEffect(() => {
    const handleActiveChatChanged = (event: Event) => {
      const customEvent = event as CustomEvent<{ chatId?: string }>;
      const targetId = customEvent.detail?.chatId;
      if (targetId) {
        attemptedChatIdsRef.current.delete(targetId);
      }
    };
    window.addEventListener('paradox:active-chat-changed', handleActiveChatChanged);
    return () => {
      window.removeEventListener('paradox:active-chat-changed', handleActiveChatChanged);
    };
  }, []);

  useEffect(() => {
    if (!chatId || isIncognito) return;

    // If local stream is already active (driven by handleSubmit/runStreaming),
    // or a new chat is being freshly created, do not start parallel auto-resume!
    if (isLoadingRef?.current || isNewChatCreatedRef?.current) {
      return;
    }

    if (attemptedChatIdsRef.current.has(chatId)) return;

    const sessionKey = `paradox:active-turn:${chatId}`;
    const modelSessionKey = `paradox:active-turn-model:${chatId}`;
    const userMessageSessionKey = `paradox:active-turn-user-message:${chatId}`;
    const hasActiveSession =
      typeof window !== 'undefined' &&
      (Boolean(sessionStorage.getItem(sessionKey)) || Boolean(sessionStorage.getItem(userMessageSessionKey)));
    const currentMessages = messagesRef.current;
    const lastMessage = currentMessages[currentMessages.length - 1];

    const clearSessionMarkers = () => {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(sessionKey);
        sessionStorage.removeItem(modelSessionKey);
        sessionStorage.removeItem(userMessageSessionKey);
      }
    };

    // If the last message is ALREADY a complete assistant response,
    // the turn is fully finished. Clear any residual session marker and exit!
    if (
      lastMessage &&
      lastMessage.role === 'assistant' &&
      lastMessage.content.trim().length > 0 &&
      lastMessage.status !== 'streaming'
    ) {
      clearSessionMarkers();
      return;
    }

    const isUnfinishedAssistant =
      lastMessage?.role === 'assistant' &&
      (lastMessage.status === 'streaming' || lastMessage.content.trim().length === 0);

    // Only attempt auto-resume if:
    // 1) This browser tab had an active stream marker before reload/navigation
    // 2) Or the last message in history was a user message (unanswered/in-flight)
    // 3) Or the last message was an empty/in-progress assistant placeholder
    if (lastMessage && lastMessage.role !== 'user' && !isUnfinishedAssistant && !hasActiveSession) {
      return;
    }

    attemptedChatIdsRef.current.add(chatId);
    const resumeController = new AbortController();

    async function attemptStreamResumption() {
      try {
        const initialModel = typeof window !== 'undefined'
          ? sessionStorage.getItem(modelSessionKey)
          : null;
        if (initialModel && setSelectedModelId) {
          setSelectedModelId(initialModel);
        }

        const cursorQuery = lastReceivedSequenceRef.current >= 0
          ? `?afterSequence=${lastReceivedSequenceRef.current}`
          : '';
        const response = await fetch(`/api/chat/${encodeURIComponent(chatId!)}/stream${cursorQuery}`, {
          signal: resumeController.signal,
          headers: {
            Accept: 'text/event-stream',
            ...(lastReceivedSequenceRef.current >= 0
              ? { 'Last-Event-ID': String(lastReceivedSequenceRef.current) }
              : {}),
          },
        });

        if (response.status === 204 || !response.ok) {
          clearSessionMarkers();
          return;
        }

        const protocol = response.headers.get('X-Paradox-Stream-Protocol');
        if (protocol !== CHAT_STREAM_PROTOCOL || !response.body) {
          clearSessionMarkers();
          return;
        }

        const streamModel = response.headers.get('X-Paradox-Stream-Model') || initialModel || undefined;
        if (streamModel && setSelectedModelId) {
          setSelectedModelId(streamModel);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(modelSessionKey, streamModel);
          }
        }

        const reader = response.body.getReader();

        // Check if history loaded a complete assistant response while fetch was connecting
        const currentMsgs = messagesRef.current;
        const tailMsg = currentMsgs[currentMsgs.length - 1];
        if (
          tailMsg?.role === 'assistant' &&
          tailMsg.content.trim().length > 0 &&
          tailMsg.status !== 'streaming'
        ) {
          clearSessionMarkers();
          reader.cancel().catch(() => {});
          return;
        }

        setIsLoadingState(true);

        // Deduplicate streaming ID against any tail assistant message in memory
        const assistantMessageId = (tailMsg?.role === 'assistant' && tailMsg.id !== undefined)
          ? tailMsg.id
          : Date.now();

        setStreamingMessage({
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          status: 'streaming',
          model: streamModel,
        });

        // If messages array is currently empty (e.g. fresh page reload before Dexie/Cloud finished loading),
        // synchronously restore the active user query from sessionStorage so the query pill renders immediately on Frame 0.
        // reconcileActiveUserMessage is idempotent, so this cannot duplicate a pill the history loader already restored.
        const storedActiveUser = readStoredActiveTurnUserMessage<ChatMessage>(chatId);
        if (storedActiveUser) {
          setMessages((prev) => reconcileActiveUserMessage(prev, storedActiveUser));
        }

        const textDecoder = new TextDecoder();
        const streamDecoder = new ChatStreamDecoder();
        let accumulatedContent = '';
        let serverSavedMessageId: string | undefined;
        let hasStreamError = false;
        let streamErrorMessage: string | null = null;

        let flushRafId: number | null = null;
        let flushTimerId: ReturnType<typeof setTimeout> | null = null;
        let pendingFlush = false;

        const doFlush = () => {
          if (!pendingFlush || resumeController.signal.aborted) return;
          pendingFlush = false;
          const content = accumulatedContent;
          setStreamingMessage(previous => {
            if (!previous) return { id: assistantMessageId, role: 'assistant', content, status: 'streaming', model: streamModel };
            if (previous.content === content) return previous;
            return { ...previous, content };
          });
        };

        const scheduleFlush = () => {
          if (flushRafId !== null || flushTimerId !== null) return;
          flushRafId = requestAnimationFrame(() => {
            flushRafId = null;
            if (flushTimerId !== null) {
              clearTimeout(flushTimerId);
              flushTimerId = null;
            }
            doFlush();
          });
          flushTimerId = setTimeout(() => {
            flushTimerId = null;
            if (flushRafId !== null) {
              cancelAnimationFrame(flushRafId);
              flushRafId = null;
            }
            doFlush();
          }, 250);
        };

        const handleVisibilityChange = () => {
          if (document.visibilityState === 'visible' && pendingFlush) {
            if (flushRafId !== null) {
              cancelAnimationFrame(flushRafId);
              flushRafId = null;
            }
            if (flushTimerId !== null) {
              clearTimeout(flushTimerId);
              flushTimerId = null;
            }
            doFlush();
          }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        // Documents the model built before the reader reattached come back the
        // same way: the projector checkpoints them and the message carries the
        // reference, so the card is there without waiting for a sync.
        const documentProjector = createArtifactStreamProjector({
          chatId: chatId!,
          messageId:
            typeof assistantMessageId === 'number'
              ? assistantMessageId
              : Number(assistantMessageId) || Date.now(),
        });
        const streamedArtifactIds = new Set<string>();
        const handleArtifactEvent = (event: ArtifactStreamEvent) => {
          documentProjector.handle(event);
          if (event.type !== 'start') return;
          streamedArtifactIds.add(event.artifactId);
          accumulatedContent = ensureArtifactReferences(accumulatedContent, streamedArtifactIds);
          pendingFlush = true;
          scheduleFlush();
        };

        // Files shared before the reader reattached are replayed from the
        // stream's buffer, so they land in the message the same way they do
        // live instead of waiting for the persisted message on the next load.
        const streamedAttachments: SharedFileDescriptor[] = [];
        const applyAttachment = (attachment: SharedFileDescriptor) => {
          if (streamedAttachments.some((file) => file.fileId === attachment.fileId)) return;
          streamedAttachments.push(attachment);
          setStreamingMessage((previous) => {
            const attachments = [...streamedAttachments];
            if (!previous) {
              return {
                id: assistantMessageId,
                role: 'assistant',
                content: accumulatedContent,
                model: streamModel,
                attachments,
              };
            }
            return { ...previous, attachments };
          });
        };

        let isDone = false;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const textChunk = textDecoder.decode(value, { stream: true });
            const events = streamDecoder.push(textChunk);

            for (const event of events) {
              if (typeof event.id === 'number') {
                lastReceivedSequenceRef.current = Math.max(lastReceivedSequenceRef.current, event.id);
              }
              if (event.type === 'content') {
                accumulatedContent += event.content;
                pendingFlush = true;
                scheduleFlush();
              } else if (event.type === 'attachment') {
                applyAttachment(event.attachment);
              } else if (event.type === 'artifact') {
                handleArtifactEvent(event.artifact);
              } else if (event.type === 'error') {
                hasStreamError = true;
                streamErrorMessage = event.error || 'The model response was interrupted.';
                isDone = true;
                break;
              } else if (event.type === 'done') {
                if (event.messageId) {
                  serverSavedMessageId = event.messageId;
                }
                isDone = true;
                break;
              }
            }

            if (isDone) break;
          }

          if (isDone) {
            reader.cancel().catch(() => {});
          }
        } finally {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
          if (flushRafId !== null) cancelAnimationFrame(flushRafId);
          if (flushTimerId !== null) clearTimeout(flushTimerId);
        }

        const remainingEvents = streamDecoder.finish();
        for (const event of remainingEvents) {
          if (typeof event.id === 'number') {
            lastReceivedSequenceRef.current = Math.max(lastReceivedSequenceRef.current, event.id);
          }
          if (event.type === 'content') {
            accumulatedContent += event.content;
          } else if (event.type === 'attachment') {
            applyAttachment(event.attachment);
          } else if (event.type === 'artifact') {
            handleArtifactEvent(event.artifact);
          } else if (event.type === 'error') {
            hasStreamError = true;
            streamErrorMessage = event.error || 'The model response was interrupted.';
          } else if (event.type === 'done' && event.messageId) {
            serverSavedMessageId = event.messageId;
          }
        }

        if (hasStreamError) {
          console.warn('[Paradox Stream] Auto-resume stopped due to stream error:', streamErrorMessage);
          void documentProjector.settle('failed');
          clearSessionMarkers();
          setStreamingMessage(null);
          setIsLoadingState(false);
          return;
        }

        if (accumulatedContent.trim()) {
          const resolvedId = serverSavedMessageId ?? assistantMessageId;
          const capturedContent = ensureArtifactReferences(accumulatedContent, streamedArtifactIds);
          const currentModel = streamModel;

          // 1. Instant UI finalization: clear cursor and reveal action buttons immediately
          setMessages((prev) => {
            // Fallback: If prev is empty (e.g. reload completed stream before history finished loading),
            // recover the user message from sessionStorage. Idempotent — never duplicates an existing pill.
            const baseList = reconcileActiveUserMessage(prev, readStoredActiveTurnUserMessage<ChatMessage>(chatId));

            const lastIndex = baseList.length - 1;
            const hasTailAssistant = lastIndex >= 0 && baseList[lastIndex]?.role === 'assistant';
            const finalMsg: ChatMessage = {
              id: resolvedId,
              role: 'assistant',
              content: capturedContent,
              model: currentModel,
              ...(streamedAttachments.length > 0
                ? { attachments: [...streamedAttachments] }
                : {}),
            };

            const nextMsgs = hasTailAssistant
              ? [...baseList.slice(0, lastIndex), finalMsg]
              : [...baseList, finalMsg];

            // Refresh the in-memory cache with the completed turn
            setChatMemoryCache(chatId!, {
              cloudUpdatedAt: new Date().toISOString(),
              hasMore: false,
              messages: nextMsgs,
              oldestPosition: nextMsgs[0]?.position ?? null,
              modelId: currentModel,
            });

            return nextMsgs;
          });

          setStreamingMessage(null);
          setIsLoadingState(false);
          clearSessionMarkers();
          if (currentModel && typeof window !== 'undefined') {
            sessionStorage.setItem(`paradox:selected-model:${chatId}`, currentModel);
          }

          // 2. Asynchronous background persistence — never blocks UI responsiveness
          void (async () => {
            try {
              await documentProjector.settle('failed');
              let finalServerId = serverSavedMessageId;
              // Only persist to cloud if the server didn't already save it
              if (!finalServerId && chatId) {
                const cloudRes: any = await appendCloudMessage(chatId, {
                  role: 'assistant',
                  content: capturedContent,
                  modelId: currentModel,
                  ...(streamedAttachments.length > 0
                    ? { attachmentDescriptors: [...streamedAttachments] as unknown as Record<string, unknown>[] }
                    : {}),
                });
                if (cloudRes?.message?.id) {
                  finalServerId = cloudRes.message.id;
                }
              }
              if (chatId) {
                const existingLocal = await db.messages
                  .where('chatId')
                  .equals(chatId)
                  .reverse()
                  .first();
                if (
                  !existingLocal ||
                  existingLocal.role !== 'assistant' ||
                  existingLocal.content.trim() !== capturedContent.trim()
                ) {
                  await db.messages.add({
                    chatId,
                    role: 'assistant',
                    content: capturedContent,
                    createdAt: Date.now(),
                    model: currentModel,
                  });
                }
                await db.chats.update(chatId, {
                  updatedAt: Date.now(),
                  ...(currentModel ? { modelMode: currentModel } : {}),
                });
              }
            } catch (persistErr) {
              console.warn('[Paradox Stream] Auto-resume cloud persistence warning:', persistErr);
            }
          })();
        } else {
          setStreamingMessage(null);
          setIsLoadingState(false);
          clearSessionMarkers();
        }
      } catch (err) {
        const isUnloading = isPageUnloading();
        if (!resumeController.signal.aborted && !isUnloading) {
          console.warn('[Paradox Stream] Auto-resume failed or completed:', err);
          clearSessionMarkers();
        }
        setIsLoadingState(false);
        setStreamingMessage(null);
      }
    }

    void attemptStreamResumption().catch(() => {});

    return () => {
      try {
        resumeController.abort();
      } catch {}
      if (chatId) {
        attemptedChatIdsRef.current.delete(chatId);
      }
    };
  }, [chatId, isIncognito, isLoadingRef, isNewChatCreatedRef, setIsLoadingState, setMessages, setStreamingMessage, setSelectedModelId]);
}
