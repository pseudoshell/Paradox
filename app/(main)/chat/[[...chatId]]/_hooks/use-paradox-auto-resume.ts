"use client";

import { useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
  CHAT_STREAM_PROTOCOL,
  ChatStreamDecoder,
  type ChatStreamEvent,
} from '@/lib/streaming/chat-stream-protocol';
import {
  RESUME_MAX_ATTEMPTS,
  RESUME_SILENCE_LIMIT_MS,
  isRetryableResumeFailure,
  resumeRetryDelayMs,
} from '@/lib/streaming/resume-policy';
import { persistSettledTurn } from '@/lib/chat-stream/persist-turn';
import { setChatMemoryCache, setSidebarChatModel } from '@/lib/chats/memory-cache';
import { reconcileActiveUserMessage, readStoredActiveTurnUserMessage } from '@/lib/chats/active-turn-restore';
import { isPageUnloading } from '@/lib/client-unload';
import { ensureArtifactReferences } from '@/lib/artifacts/reference';
import type { ArtifactStreamEvent } from '@/lib/artifacts/stream';
import { createArtifactStreamProjector } from '@/lib/artifacts/stream-projector';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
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
  /**
   * Where the hook publishes its own stop, so the composer's stop button can end
   * a turn this hook is following. Without it the reader's stop only aborted the
   * original request, which may already be gone, and the reattach kept the
   * caret running on an answer nobody was reading.
   */
  stopRef?: MutableRefObject<(() => void) | null>;
}

/** Sleeps, but wakes up immediately when the reader leaves the chat. */
function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', stop, { once: true });
  });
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
  stopRef,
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

    const clearSessionMarkers = () => {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(sessionKey);
        sessionStorage.removeItem(modelSessionKey);
        sessionStorage.removeItem(userMessageSessionKey);
      }
    };

    // Ask the server whether this chat has a live turn instead of guessing from
    // the local tail. A partial saved by an earlier visit looks exactly like a
    // finished answer, and markers live in one tab, so both are unreliable when
    // a chat is reopened. The probe is a cheap request that answers 204 when
    // nothing is running, and the stream itself when something is.
    const isProbe = !hasActiveSession;

    // Captured for the cleanup: the ref itself outlives this effect.
    const attemptedChatIds = attemptedChatIdsRef.current;
    attemptedChatIds.add(chatId);
    const resumeController = new AbortController();

    // ---- One turn, shared by every attempt -----------------------------------
    // A retry continues the same answer: the text already applied and the files
    // already shown survive the reattach instead of being rebuilt from scratch.
    const initialModel = typeof window !== 'undefined'
      ? sessionStorage.getItem(modelSessionKey)
      : null;
    if (initialModel && setSelectedModelId) {
      setSelectedModelId(initialModel);
    }

    let streamModel: string | undefined = initialModel ?? undefined;
    let accumulatedContent = '';
    let serverSavedMessageId: string | undefined;
    let assistantMessageId: number | string = Date.now();
    let streamingStarted = false;
    /** Last time any frame arrived, pings included, so silence is measurable. */
    let lastFrameAt = Date.now();
    const streamedAttachments: SharedFileDescriptor[] = [];
    const streamedArtifactIds = new Set<string>();

    let flushRafId: number | null = null;
    let flushTimerId: ReturnType<typeof setTimeout> | null = null;
    let pendingFlush = false;

    const doFlush = () => {
      if (!pendingFlush || resumeController.signal.aborted) return;
      pendingFlush = false;
      const content = accumulatedContent;
      setStreamingMessage(previous => {
        if (!previous) {
          return { id: assistantMessageId, role: 'assistant', content, status: 'streaming', model: streamModel };
        }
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
    let documentProjector: ReturnType<typeof createArtifactStreamProjector> | null = null;
    const projector = () => {
      documentProjector ??= createArtifactStreamProjector({
        chatId,
        messageId:
          typeof assistantMessageId === 'number'
            ? assistantMessageId
            : Number(assistantMessageId) || Date.now(),
      });
      return documentProjector;
    };

    const handleArtifactEvent = (event: ArtifactStreamEvent) => {
      projector().handle(event);
      if (event.type !== 'start') return;
      streamedArtifactIds.add(event.artifactId);
      accumulatedContent = ensureArtifactReferences(accumulatedContent, streamedArtifactIds);
      pendingFlush = true;
      scheduleFlush();
    };

    // Files shared before the reader reattached are replayed from the stream's
    // buffer, so they land in the message the same way they do live instead of
    // waiting for the persisted message on the next load.
    const applyAttachment = (attachment: SharedFileDescriptor) => {
      if (streamedAttachments.some(file => file.fileId === attachment.fileId)) return;
      streamedAttachments.push(attachment);
      setStreamingMessage(previous => {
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

    const beginStreaming = (tail: ChatMessage | undefined) => {
      if (streamingStarted) return;
      streamingStarted = true;
      // Deduplicate streaming ID against any tail assistant message in memory
      assistantMessageId = tail?.role === 'assistant' && tail.id !== undefined
        ? tail.id
        : Date.now();

      setIsLoadingState(true);
      setStreamingMessage({
        id: assistantMessageId,
        role: 'assistant',
        content: accumulatedContent,
        status: 'streaming',
        model: streamModel,
      });

      // If messages array is currently empty (e.g. fresh page reload before Dexie/Cloud finished loading),
      // synchronously restore the active user query from sessionStorage so the query pill renders immediately on Frame 0.
      // reconcileActiveUserMessage is idempotent, so this cannot duplicate a pill the history loader already restored.
      const storedActiveUser = readStoredActiveTurnUserMessage<ChatMessage>(chatId);
      if (storedActiveUser) {
        setMessages(prev => reconcileActiveUserMessage(prev, storedActiveUser));
      }
    };

    const stopStreamingLocally = () => {
      if (flushRafId !== null) cancelAnimationFrame(flushRafId);
      if (flushTimerId !== null) clearTimeout(flushTimerId);
      flushRafId = null;
      flushTimerId = null;
      pendingFlush = false;
      setStreamingMessage(null);
      setIsLoadingState(false);
    };

    const applyEvent = (event: ChatStreamEvent): 'continue' | 'done' | 'error' => {
      lastFrameAt = Date.now();
      if (typeof event.id === 'number') {
        lastReceivedSequenceRef.current = Math.max(lastReceivedSequenceRef.current, event.id);
      }
      if (event.type === 'content') {
        accumulatedContent += event.content;
        pendingFlush = true;
        scheduleFlush();
        return 'continue';
      }
      if (event.type === 'message') {
        // The server restates the whole answer, so a reader that already had a
        // prefix replaces it instead of appending a second copy.
        accumulatedContent = event.content;
        pendingFlush = true;
        scheduleFlush();
        return 'continue';
      }
      if (event.type === 'attachment') {
        applyAttachment(event.attachment);
        return 'continue';
      }
      if (event.type === 'artifact') {
        handleArtifactEvent(event.artifact);
        return 'continue';
      }
      if (event.type === 'done') {
        if (event.messageId) serverSavedMessageId = event.messageId;
        return 'done';
      }
      if (event.type === 'error') {
        return 'error';
      }
      return 'continue';
    };

    const settleWithContent = async (content: string, skipCloud: boolean) => {
      const capturedContent = ensureArtifactReferences(content, streamedArtifactIds);
      const resolvedId = serverSavedMessageId ?? assistantMessageId;

      // 1. Instant UI finalization: clear cursor and reveal action buttons immediately
      setMessages(prev => {
        // Fallback: If prev is empty (e.g. reload completed stream before history finished loading),
        // recover the user message from sessionStorage. Idempotent — never duplicates an existing pill.
        const baseList = reconcileActiveUserMessage(prev, readStoredActiveTurnUserMessage<ChatMessage>(chatId));

        const lastIndex = baseList.length - 1;
        const hasTailAssistant = lastIndex >= 0 && baseList[lastIndex]?.role === 'assistant';
        const finalMsg: ChatMessage = {
          id: resolvedId,
          role: 'assistant',
          content: capturedContent,
          model: streamModel,
          ...(streamedAttachments.length > 0 ? { attachments: [...streamedAttachments] } : {}),
        };

        const nextMsgs = hasTailAssistant
          ? [...baseList.slice(0, lastIndex), finalMsg]
          : [...baseList, finalMsg];

        // Refresh the in-memory cache with the completed turn
        setChatMemoryCache(chatId, {
          cloudUpdatedAt: new Date().toISOString(),
          hasMore: false,
          messages: nextMsgs,
          oldestPosition: nextMsgs[0]?.position ?? null,
          modelId: streamModel,
        });

        return nextMsgs;
      });

      setStreamingMessage(null);
      setIsLoadingState(false);
      clearSessionMarkers();
      if (streamModel && typeof window !== 'undefined') {
        setSidebarChatModel(chatId, streamModel);
      }

      await persistSettledTurn({
        chatId,
        content: capturedContent,
        modelId: streamModel,
        attachments: streamedAttachments,
        // A row the server already wrote is never written again; a failure is
        // its own writer's business, so only the local cache is refreshed there.
        serverMessageId: serverSavedMessageId,
        skipCloud,
      });
    };

    /**
     * The reader stopped this turn. Everything already applied stays on screen,
     * the caret goes away, and the retries stop: the server was told to abort,
     * so the partial it holds is the answer.
     */
    const stopNow = () => {
      try {
        resumeController.abort();
      } catch {}
      if (flushRafId !== null) cancelAnimationFrame(flushRafId);
      if (flushTimerId !== null) clearTimeout(flushTimerId);
      flushRafId = null;
      flushTimerId = null;
      pendingFlush = false;
      // The stop reached the server, which writes the partial itself.
      if (accumulatedContent.trim()) {
        void settleWithContent(accumulatedContent, true);
      } else {
        stopStreamingLocally();
        clearSessionMarkers();
      }
    };
    if (stopRef) stopRef.current = stopNow;

    /**
     * One connection attempt. Returns `retry` for the failures a reattach can
     * fix; every definitive ending is handled here and returns `settled`.
     */
    const runAttempt = async (): Promise<'settled' | 'retry'> => {
      const query = new URLSearchParams();
      if (lastReceivedSequenceRef.current >= 0) {
        query.set('afterSequence', String(lastReceivedSequenceRef.current));
      } else if (isProbe) {
        // Nothing held locally: this connection only asks whether a turn is live.
        query.set('probe', '1');
      }
      const queryString = query.toString();
      const cursorQuery = queryString ? `?${queryString}` : '';

      let response: Response;
      try {
        response = await fetch(`/api/chat/${encodeURIComponent(chatId)}/stream${cursorQuery}`, {
          signal: resumeController.signal,
          headers: {
            Accept: 'text/event-stream',
            ...(lastReceivedSequenceRef.current >= 0
              ? { 'Last-Event-ID': String(lastReceivedSequenceRef.current) }
              : {}),
          },
        });
      } catch (error) {
        if (resumeController.signal.aborted) return 'settled';
        return isRetryableResumeFailure(error) ? 'retry' : 'settled';
      }

      // Nothing left to attach to. A retry may still be holding text from the
      // connection that dropped, and that text is kept.
      const endWithoutStream = async () => {
        clearSessionMarkers();
        if (accumulatedContent.trim()) {
          await settleWithContent(accumulatedContent, true);
        } else {
          stopStreamingLocally();
        }
      };

      if (response.status === 204 || !response.ok) {
        await endWithoutStream();
        return 'settled';
      }

      const protocol = response.headers.get('X-Paradox-Stream-Protocol');
      if (protocol !== CHAT_STREAM_PROTOCOL || !response.body) {
        await endWithoutStream();
        return 'settled';
      }

      streamModel = response.headers.get('X-Paradox-Stream-Model') || streamModel;
      if (streamModel && setSelectedModelId) {
        setSelectedModelId(streamModel);
        if (typeof window !== 'undefined') {
          sessionStorage.setItem(modelSessionKey, streamModel);
        }
      }

      const reader = response.body.getReader();
      // The server answered with a live stream, so whatever the local tail says
      // is incomplete by definition — the replay is the authority, and it is
      // applied from the first frame rather than appended to a partial.
      const tail = messagesRef.current[messagesRef.current.length - 1];
      beginStreaming(tail);

      const textDecoder = new TextDecoder();
      const streamDecoder = new ChatStreamDecoder();
      let hasStreamError = false;
      let streamErrorMessage: string | null = null;
      let finished = false;
      let wentSilent = false;

      // The server pings while it is alive; no frame at all means the socket is
      // half-open, so the attempt is abandoned and the outer loop reconnects.
      lastFrameAt = Date.now();
      const watchdog = setInterval(() => {
        if (Date.now() - lastFrameAt <= RESUME_SILENCE_LIMIT_MS) return;
        wentSilent = true;
        reader.cancel().catch(() => {});
      }, 5_000);

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const events = streamDecoder.push(textDecoder.decode(value, { stream: true }));
          for (const event of events) {
            const outcome = applyEvent(event);
            if (outcome === 'error') {
              hasStreamError = true;
              streamErrorMessage = event.type === 'error' ? event.error : 'The model response was interrupted.';
              finished = true;
              break;
            }
            if (outcome === 'done') {
              finished = true;
              break;
            }
          }
          if (finished) break;
        }
        if (finished) reader.cancel().catch(() => {});
      } catch (error) {
        if (resumeController.signal.aborted) return 'settled';
        if (isRetryableResumeFailure(error)) {
          // The connection dropped mid-answer: keep what arrived and reattach.
          console.warn('[Paradox Stream] Auto-resume connection dropped; retrying from the last frame.');
          return 'retry';
        }
        throw error;
      } finally {
        clearInterval(watchdog);
      }

      if (wentSilent) {
        console.warn('[Paradox Stream] Auto-resume went silent; retrying from the last frame.');
        return 'retry';
      }

      for (const event of streamDecoder.finish()) {
        const outcome = applyEvent(event);
        if (outcome === 'error') {
          hasStreamError = true;
          streamErrorMessage = event.type === 'error' ? event.error : 'The model response was interrupted.';
        }
      }

      if (hasStreamError) {
        console.warn('[Paradox Stream] Auto-resume stopped due to stream error:', streamErrorMessage);
        void documentProjector?.settle('failed');
        clearSessionMarkers();
        if (accumulatedContent.trim()) {
          // The server kept this partial too; show it here rather than a blank.
          await settleWithContent(accumulatedContent, true);
        } else {
          stopStreamingLocally();
        }
        return 'settled';
      }

      if (accumulatedContent.trim()) {
        await settleWithContent(accumulatedContent, false);
      } else {
        clearSessionMarkers();
        stopStreamingLocally();
      }

      return 'settled';
    };

    async function runResumeAttempts() {
      for (let attempt = 0; attempt < RESUME_MAX_ATTEMPTS; attempt += 1) {
        if (resumeController.signal.aborted) return;

        let outcome: 'settled' | 'retry' = 'settled';
        try {
          outcome = await runAttempt();
        } catch (error) {
          if (resumeController.signal.aborted) return;
          if (!isRetryableResumeFailure(error)) {
            console.warn('[Paradox Stream] Auto-resume failed:', error);
            clearSessionMarkers();
            stopStreamingLocally();
            return;
          }
          outcome = 'retry';
        }

        if (outcome === 'settled') return;
        if (attempt + 1 >= RESUME_MAX_ATTEMPTS) break;

        const delay = resumeRetryDelayMs(attempt);
        console.warn(`[Paradox Stream] Auto-resume retry ${attempt + 1} of ${RESUME_MAX_ATTEMPTS} in ${delay}ms`);
        await waitForRetry(delay, resumeController.signal);
      }

      // Out of attempts. Whatever arrived is the answer so far, so it is kept
      // rather than dropped; the server has the same partial, and the next mount
      // makes one more attempt if the session markers are still there.
      if (accumulatedContent.trim()) {
        await settleWithContent(accumulatedContent, true);
      } else {
        stopStreamingLocally();
      }
    }

    void runResumeAttempts();

    return () => {
      if (stopRef && stopRef.current === stopNow) stopRef.current = null;
      try {
        resumeController.abort();
      } catch {}
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (flushRafId !== null) cancelAnimationFrame(flushRafId);
      if (flushTimerId !== null) clearTimeout(flushTimerId);
      if (chatId) {
        attemptedChatIds.delete(chatId);
      }
    };
  }, [chatId, isIncognito, isLoadingRef, isNewChatCreatedRef, setIsLoadingState, setMessages, setStreamingMessage, setSelectedModelId, stopRef]);
}
