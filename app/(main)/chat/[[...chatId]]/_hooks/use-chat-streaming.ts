"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { isActionableFailureMessage } from '@/lib/providers/provider-failures';
import { resumeChatStream, streamChatContent } from '@/lib/chat-client';
import { isPageUnloading } from '@/lib/client-unload';
import { db } from '@/lib/db';
import { MODELS_REGISTRY } from '@/lib/models';
import { pruneChatHistory } from '@/utils/chat-context';
import { createDeepResearchArtifactProjector } from '@/lib/artifacts/deep-research-stream';
import { createArtifactStreamProjector } from '@/lib/artifacts/stream-projector';
import { ensureArtifactReferences } from '@/lib/artifacts/reference';
import { ensureReportArtifactTerminalStatus } from '@/lib/artifacts/deep-research';
import { artifactRepository } from '@/lib/artifacts/repository';
import { publishArtifactSnapshot } from '@/lib/artifacts/runtime-store';
import type { ArtifactBundle, UpsertArtifactDraftInput } from '@/lib/artifacts/types';
import { buildArtifactRequestContext } from '@/lib/artifacts/request-context';
import {
  buildModelCredentialHeaders,
  getModelCredentialPreference,
  type ModelCredentialPreference,
} from '@/lib/credentials/model-credential-preferences';
import { renameCloudChat, reserveCloudResearchTurn } from '@/lib/chats/client';
import {
  RESUME_MAX_ATTEMPTS,
  isRetryableResumeFailure,
  resumeRetryDelayMs,
} from '@/lib/streaming/resume-policy';
import { persistSettledTurn } from '@/lib/chat-stream/persist-turn';
import { cancelCloudRun, streamCloudRunEvents } from '@/lib/runs/client';
import { setChatMemoryCache, setSidebarChatModel } from '@/lib/chats/memory-cache';
import { getAuthGeneration, isCurrentAuthGeneration } from '@/lib/auth/client-storage';

import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import type { ChatMessage } from '../_lib/types';



function sanitizeClientErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Failed to generate response. Please try again.';
  }
  const msg = error.message.toLowerCase();
  if (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('connection') ||
    msg.includes('terminated') ||
    msg.includes('closed')
  ) {
    return 'Connection was interrupted. Please check your network and try again.';
  }
  if (isActionableFailureMessage(error.message)) {
    return error.message;
  }
  if (
    error.message.startsWith('The model response') ||
    error.message.startsWith('The requested model') ||
    error.message.startsWith('The response completed') ||
    error.message.startsWith('The research') ||
    error.message.startsWith('An unexpected error') ||
    error.message.startsWith('Failed to generate')
  ) {
    return error.message;
  }
  return 'The model response could not be completed. Please try again.';
}

interface UseChatStreamingOptions {
  chatId: string | null;
  researchEnabledRef: MutableRefObject<boolean>;
  selectedMcpIdsRef: MutableRefObject<string[]>;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  isIncognito?: boolean;
}

export function useChatStreaming({
  chatId,
  researchEnabledRef,
  selectedMcpIdsRef,
  setMessages,
  setStreamingMessage,
  setError,
  isIncognito = false,
}: UseChatStreamingOptions) {

  const [isLoading, setIsLoading] = useState(() => (
    typeof window !== 'undefined' && chatId
      ? Boolean(sessionStorage.getItem(`pending-stream-${chatId}`))
      : false
  ));
  const isLoadingRef = useRef(isLoading);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  /** Whether the server acknowledged the last stop; the turn's writer needs to know. */
  const stopAcceptedRef = useRef(true);
  /**
   * Why the reader was released. Leaving a chat is not stopping a turn: the
   * request is dropped so this tab stops rendering it, while the server keeps
   * generating and buffering. Only an explicit stop ends the turn.
   */
  const endIntentRef = useRef<'stop' | 'detach' | null>(null);

  const currentChatIdRef = useRef(chatId);
  useEffect(() => {
    currentChatIdRef.current = chatId;
  }, [chatId]);

  const setIsLoadingState = useCallback((value: boolean) => {
    setIsLoading(value);
    isLoadingRef.current = value;
  }, []);

  const releaseStream = useCallback((intent: 'stop' | 'detach') => {
    endIntentRef.current = intent;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {}
      abortControllerRef.current = null;
    }
    setIsLoadingState(false);
  }, [setIsLoadingState]);

  /**
   * Navigation only. The turn is not ours to kill when the person opens another
   * chat, so the reader is released and the server keeps working; the session
   * markers stay, which is what lets the chat reattach when they come back.
   */
  const handleDetach = useCallback(() => {
    releaseStream('detach');
  }, [releaseStream]);

  const handleLocalStop = handleDetach;

  const handleStop = useCallback(() => {
    if (chatId) {
      // Markers are cleared only once the stop has been accepted: clearing them
      // first left a running generation with nothing on this device pointing at it.
      stopAcceptedRef.current = true;
      fetch(`/api/chat/${encodeURIComponent(chatId)}/stop`, { method: 'POST' })
        .then((response) => {
          stopAcceptedRef.current = response.ok;
        })
        .catch((err) => {
          stopAcceptedRef.current = false;
          console.warn('Failed to stop cloud chat stream:', err);
        })
        .finally(() => {
          if (typeof window === 'undefined') return;
          sessionStorage.removeItem(`paradox:active-turn:${chatId}`);
          sessionStorage.removeItem(`paradox:active-turn-model:${chatId}`);
          sessionStorage.removeItem(`paradox:active-turn-user-message:${chatId}`);
        });
    }
    if (activeRunIdRef.current) {
      cancelCloudRun(activeRunIdRef.current).catch((err) => {
        console.warn('Failed to cancel cloud run:', err);
      });
      activeRunIdRef.current = null;
    }
    releaseStream('stop');
  }, [chatId, releaseStream]);

  const triggerTitleGeneration = useCallback(async (
    chatId: string,
    firstQuery: string,
    modelMode: string,
  ) => {
    try {
      const modelConfig =
        MODELS_REGISTRY.find(model => model.id === modelMode) ||
        MODELS_REGISTRY[0];
      const credentialPreference = getModelCredentialPreference(
        modelConfig.provider,
      );
      const response = await fetch('/api/chat/title', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildModelCredentialHeaders(credentialPreference),
        },
        body: JSON.stringify({ firstQuery, modelMode }),
      });

      if (response.ok) {
        const { title } = await response.json();
        if (title && title.trim()) {
          const cleanTitle = title.trim().replace(/^["']|["']$/g, '');
          try {
            await renameCloudChat(chatId, cleanTitle);
          } catch (error) {
            console.warn('Cloud rename in title generator failed:', error);
          }
          try {
            await db.chats.update(chatId, { title: cleanTitle, updatedAt: Date.now() });
          } catch {
            // Dexie update
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('paradox:chat-renamed', {
                detail: { chatId, title: cleanTitle },
              }),
            );
          }
        }
      }
    } catch (error) {
      console.error('Failed to auto-generate chat title:', error);
    }
  }, []);

  const runStreaming = useCallback(async (
    chatId: string,
    modelId: string,
    history: ChatMessage[],
    userMsg: ChatMessage,
    assistantMessageId: number,
  ) => {
    const isResearch = researchEnabledRef.current;

    const activeModel = MODELS_REGISTRY.find(model => model.id === modelId) || MODELS_REGISTRY[0];
    const modelCredentialPreference: ModelCredentialPreference = getModelCredentialPreference(
      activeModel.provider,
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestGeneration = getAuthGeneration();
    setIsLoadingState(true);
    setError(null);


    let accumulatedContent = '';
    // Files the agent shares arrive as they are produced; the array outlives the
    // try block so a stop or a failure can still carry them into the message.
    const streamedAttachments: SharedFileDescriptor[] = [];
    let visibilityChangeHandler: (() => void) | null = null;
    const artifactProjector = isResearch
      ? createDeepResearchArtifactProjector({
          chatId,
          messageId: assistantMessageId,
          fallbackTitle: userMsg.content,
        })
      : null;
    const isEphemeral = isIncognito || chatId === 'temporary';
    const documentProjector = createArtifactStreamProjector({
      chatId,
      messageId: assistantMessageId,
      ephemeral: isEphemeral,
    });
    const streamedArtifactIds = new Set<string>();
    let artifactPersistenceQueue = Promise.resolve();

    const persistArtifact = (bundle: ArtifactBundle): Promise<void> => {
      if (!isCurrentAuthGeneration(requestGeneration)) {
        return Promise.resolve();
      }

      if (isEphemeral) {
        publishArtifactSnapshot(bundle);
        return Promise.resolve();
      }

      const input: UpsertArtifactDraftInput = {
        id: bundle.artifact.id,
        chatId: bundle.artifact.chatId,
        messageId: bundle.artifact.messageId,
        kind: bundle.artifact.kind,
        title: bundle.artifact.title,
        status: bundle.artifact.status,
        markdown: bundle.version.markdown,
        sources: bundle.version.sources,
        now: bundle.artifact.updatedAt,
      };

      artifactPersistenceQueue = artifactPersistenceQueue
        .catch(() => undefined)
        .then(async () => {
          const persisted = await artifactRepository.upsertDraft(input);
          publishArtifactSnapshot(persisted);
        })
        .catch(error => {
          console.warn('[Artifact Save] Failed to checkpoint report:', error);
        });
      return artifactPersistenceQueue;
    };

    const projectArtifact = (
      content: string,
      options?: { force?: boolean; status?: 'streaming' | 'complete' | 'failed' },
    ) => {
      const bundle = artifactProjector?.project(content, options);
      if (bundle) publishArtifactSnapshot(bundle);
      return bundle ?? null;
    };

    try {
      if (typeof window !== 'undefined' && chatId && !isEphemeral) {
        sessionStorage.setItem(`paradox:active-turn:${chatId}`, 'true');
        sessionStorage.setItem(`paradox:active-turn-model:${chatId}`, modelId);
        sessionStorage.setItem(`paradox:active-turn-user-message:${chatId}`, JSON.stringify(userMsg));
      }
      const userAssistantHistory = history.filter(
        (msg): msg is ChatMessage & { role: 'user' | 'assistant' } =>
          msg.role === 'user' || msg.role === 'assistant',
      );
      const historyPruned = pruneChatHistory(userAssistantHistory, 500, 4);
      const payload = [
        ...historyPruned,
        {
          content: userMsg.content,
          images: userMsg.images,
          pdfs: userMsg.pdfs,
          attachments: userMsg.attachments,
          role: userMsg.role,
        },
      ];

      const artifactContext = await buildArtifactRequestContext(payload, userMsg.content);
      const thinkingStartTime = Date.now();
      let thinkingDuration = 0;
      const researchStartTime = Date.now();
      let researchDuration = 0;
      let flushRafId: number | null = null;
      let flushTimerId: ReturnType<typeof setTimeout> | null = null;


      let pendingFlush = false;

      const doFlush = () => {
        if (!pendingFlush || !isCurrentAuthGeneration(requestGeneration)) return;
        pendingFlush = false;
        const content = accumulatedContent;
        setStreamingMessage(previous => {
          if (!previous) return { id: assistantMessageId, role: 'assistant', content, model: modelId };
          if (previous.content === content && (previous.model || modelId) === previous.model) return previous;
          return { ...previous, content, model: previous.model || modelId };
        });
        projectArtifact(content);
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
      visibilityChangeHandler = handleVisibilityChange;
      document.addEventListener('visibilitychange', handleVisibilityChange);

      if (isResearch && !isEphemeral && selectedMcpIdsRef.current.length > 0) {
        setError(
          'Connected apps are not currently supported in Deep Research mode. Please toggle off Deep Research or deselect connected apps.',
        );
        setIsLoadingState(false);
        return;
      }

      const selectedConnectorIds = isEphemeral ? [] : [...selectedMcpIdsRef.current];

      accumulatedContent = '';
      setStreamingMessage(previous => {
        if (!previous) return { id: assistantMessageId, role: 'assistant', content: '', model: modelId };
        return { ...previous, model: modelId };
      });

      const handleStreamedAttachment = (attachment: SharedFileDescriptor) => {
        if (!isCurrentAuthGeneration(requestGeneration)) return;
        if (streamedAttachments.some((file) => file.fileId === attachment.fileId)) return;
        streamedAttachments.push(attachment);
        setStreamingMessage(previous => {
          const attachments = [...streamedAttachments];
          if (!previous) {
            return { id: assistantMessageId, role: 'assistant', content: '', model: modelId, attachments };
          }
          return { ...previous, attachments };
        });
      };
      let completionResult: { messageId?: string; position?: number; completed?: boolean } | void = undefined;

      if (isResearch && chatId && !isEphemeral) {
        try {
          const reservation = await reserveCloudResearchTurn(
            chatId,
            {
              content: userMsg.content,
              idempotencyKey: crypto.randomUUID(),
              modelId,
            },
            modelCredentialPreference,
            controller.signal,
          );

          activeRunIdRef.current = reservation.runId;
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(`active-run-${chatId}`, reservation.runId);
          }

          await streamCloudRunEvents(reservation.runId, {
            onEvent: (event) => {
              if (
                event.type === 'message.delta' &&
                typeof event.payload?.delta === 'string'
              ) {
                accumulatedContent += event.payload.delta;
                accumulatedContent = ensureArtifactReferences(
                  accumulatedContent,
                  streamedArtifactIds,
                );
                if (
                  accumulatedContent.includes('</think>') &&
                  thinkingDuration === 0
                ) {
                  thinkingDuration = (Date.now() - thinkingStartTime) / 1000;
                }
                pendingFlush = true;
                scheduleFlush();
              }
            },
            signal: controller.signal,
          });
          activeRunIdRef.current = null;
          if (typeof window !== 'undefined') {
            sessionStorage.removeItem(`active-run-${chatId}`);
          }
        } catch (researchErr: any) {
          activeRunIdRef.current = null;
          if (typeof window !== 'undefined') {
            sessionStorage.removeItem(`active-run-${chatId}`);
          }

          const isConfigUnavailable =
            researchErr?.code === 'TRIGGER_CONFIGURATION_UNAVAILABLE' ||
            String(researchErr?.message || '').includes(
              'Durable execution is not configured',
            );

          if (isConfigUnavailable) {
            console.info(
              '[Deep Research] Background worker queue unconfigured; falling back to direct stream.',
            );
            await streamChatContent(
              payload,
              modelId,
              modelCredentialPreference,

              isResearch,
              (token) => {
                accumulatedContent += token;
                if (
                  accumulatedContent.includes('</think>') &&
                  thinkingDuration === 0
                ) {
                  thinkingDuration = (Date.now() - thinkingStartTime) / 1000;
                }
                pendingFlush = true;
                scheduleFlush();
              },
              selectedConnectorIds,
              controller.signal,
              (event) => {
                documentProjector.handle(event);
                if (event.type !== 'start') return;
                streamedArtifactIds.add(event.artifactId);
                accumulatedContent = ensureArtifactReferences(
                  accumulatedContent,
                  streamedArtifactIds,
                );
                pendingFlush = true;
                scheduleFlush();
              },
              artifactContext,
              undefined,
              isEphemeral,
              chatId,
              { onAttachmentEvent: handleStreamedAttachment },
            );
          } else {
            throw researchErr;
          }
        }
      } else {
        const handleArtifact = (event: Parameters<typeof documentProjector.handle>[0]) => {
          documentProjector.handle(event);
          if (event.type !== 'start') return;
          streamedArtifactIds.add(event.artifactId);
          accumulatedContent = ensureArtifactReferences(
            accumulatedContent,
            streamedArtifactIds,
          );
          pendingFlush = true;
          scheduleFlush();
        };

        const appendToken = (token: string) => {
          accumulatedContent += token;
          if (
            accumulatedContent.includes('</think>') &&
            thinkingDuration === 0
          ) {
            thinkingDuration = (Date.now() - thinkingStartTime) / 1000;
          }
          pendingFlush = true;
          scheduleFlush();
        };

        // The turn belongs to the server once it starts; a dropped socket is a
        // transport problem, so the client reattaches from its last frame rather
        // than giving up on an answer that is still being written.
        let lastSequence = -1;
        const applyReplacement = (content: string) => {
          accumulatedContent = content;
          pendingFlush = true;
          scheduleFlush();
        };

        const openPrimary = () => streamChatContent(
          payload,
          modelId,
          modelCredentialPreference,

          isResearch,
          appendToken,
          selectedConnectorIds,
          controller.signal,
          handleArtifact,
          artifactContext,
          undefined,
          isEphemeral,
          chatId,
          {
            onAttachmentEvent: handleStreamedAttachment,
            onReplaceEvent: applyReplacement,
            onSequence: (sequence: number) => {
              lastSequence = Math.max(lastSequence, sequence);
            },
          },
        );

        const reattach = async () => {
          let completion: { messageId?: string; position?: number; completed?: boolean } | undefined;
          for (let attempt = 0; attempt < RESUME_MAX_ATTEMPTS; attempt += 1) {
            if (controller.signal.aborted) break;
            try {
              completion = await resumeChatStream(
                chatId!,
                lastSequence,
                {
                  onToken: appendToken,
                  onReplace: applyReplacement,
                  onAttachment: handleStreamedAttachment,
                  onArtifact: handleArtifact,
                  onSequence: (sequence: number) => {
                    lastSequence = Math.max(lastSequence, sequence);
                  },
                },
                controller.signal,
              );
              break;
            } catch (error) {
              if (controller.signal.aborted || !isRetryableResumeFailure(error)) throw error;
              await new Promise(resolve => setTimeout(resolve, resumeRetryDelayMs(attempt)));
            }
          }
          return completion;
        };

        try {
          completionResult = await openPrimary();
        } catch (error) {
          const canReattach = !controller.signal.aborted
            && !isResearch
            && !isEphemeral
            && Boolean(chatId)
            && isRetryableResumeFailure(error);
          if (!canReattach) throw error;
          console.info('[Paradox Stream] Live connection dropped; reattaching to the running turn.');
          completionResult = await reattach();
        }
      }

      if (visibilityChangeHandler) {
        document.removeEventListener('visibilitychange', visibilityChangeHandler);
        visibilityChangeHandler = null;
      }
      if (flushRafId !== null) cancelAnimationFrame(flushRafId);
      if (flushTimerId !== null) clearTimeout(flushTimerId);

      let finalContent = ensureArtifactReferences(accumulatedContent, streamedArtifactIds);
      // A turn that ends without its done frame was cut off — the function hit
      // the platform's time limit, or the socket died and the reattach never
      // landed. Say so on the message, so the timeline offers a continue
      // instead of reading like the model simply stopped talking.
      const endedWithoutCompletion = completionResult?.completed === false
        && !controller.signal.aborted
        && endIntentRef.current === null
        && finalContent.trim().length > 0;
      if (endedWithoutCompletion) {
        finalContent = `${finalContent}\n\n<turn-limit steps="0" budget="0" reason="time" />`;
      }
      if (thinkingDuration > 0 && finalContent.includes('</think>')) {
        finalContent = finalContent.replace(
          '</think>',
          `</think><thinkingTime>${thinkingDuration.toFixed(1)}</thinkingTime>`,
        );
      }
      if (isResearch) {
        researchDuration = (Date.now() - researchStartTime) / 1000;
        finalContent += `<researchTime>${researchDuration.toFixed(1)}</researchTime>`;
      }
      if (!isCurrentAuthGeneration(requestGeneration)) {
        // A session refresh mid-turn. The answer is finished either way, so the
        // streaming slot must be released before bailing — leaving it set pins a
        // caret to the last message forever, because nothing else clears it.
        setStreamingMessage(null);
        setIsLoadingState(false);
        return;
      }

      // 1. Instant UI completion: finalize state immediately so cursor vanishes and action bar reveals with zero delay
      // Released before the append: the updater below writes the memory cache, and
      // anything it throws would otherwise leave the caret running.
      setStreamingMessage(null);
      setIsLoadingState(false);
      let serverPosition: number | undefined = completionResult?.position;

      setMessages(previous => {
        const lastMsg = previous[previous.length - 1];
        const nextPos = serverPosition ?? (typeof lastMsg?.position === 'number' ? lastMsg.position + 1 : undefined);
        const updated = [...previous, {
          content: finalContent,
          id: assistantMessageId,
          position: nextPos,
          role: 'assistant' as const,
          model: modelId,
          ...(streamedAttachments.length > 0 ? { attachments: [...streamedAttachments] } : {}),
        }];
        if (chatId && !isEphemeral) {
          setChatMemoryCache(chatId, {
            cloudUpdatedAt: new Date().toISOString(),
            hasMore: false,
            messages: updated,
            oldestPosition: updated[0]?.position ?? null,
            modelId,
          });
        }
        return updated;
      });
      if (typeof window !== 'undefined' && chatId) {
        sessionStorage.removeItem(`paradox:active-turn:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-model:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-user-message:${chatId}`);
        // The turn just ran on this model; that settles which model the chat is
        // on, in the same places a manual pick would record it.
        setSidebarChatModel(chatId, modelId);
      }

      // 2. Asynchronous background persistence — never blocks UI responsiveness
      void (async () => {
        try {
          await documentProjector.settle();
          const finalArtifact = projectArtifact(finalContent, { force: true });
          if (finalArtifact) await persistArtifact(finalArtifact);

          if (!isResearch) {
            const settled = await persistSettledTurn({
              chatId,
              content: finalContent,
              modelId,
              attachments: streamedAttachments,
              serverMessageId: completionResult?.messageId,
              ephemeral: isEphemeral,
            });
            if (!isCurrentAuthGeneration(requestGeneration)) return;
            if (typeof settled.position === 'number') serverPosition = settled.position;
          }

          if (history.length === 0 && !isEphemeral) {
            const titleQuery = userMsg.content.trim() ||
              (userMsg.attachments?.[0]?.name ? `File: ${userMsg.attachments[0].name}` : '') ||
              (userMsg.images?.[0] ? 'Image Query' : '') ||
              (userMsg.pdfs?.[0]?.name ? `Document: ${userMsg.pdfs[0].name}` : 'New Chat');
            void triggerTitleGeneration(chatId, titleQuery, modelId);
          }
        } catch (err) {
          console.warn('[Paradox Stream] Background persistence completed with warning:', err);
        }
      })();
    } catch (error: any) {
      const isUnloading = isPageUnloading();
      if (isUnloading) {
        // Page is actively reloading or navigating away; cleanly bail without modifying React state
        return;
      }

      const isAbort = error?.name === 'AbortError'
        || error?.message === 'Aborted'
        || String(error?.message || '').toLowerCase().includes('abort');
      const endIntent = endIntentRef.current;
      endIntentRef.current = null;
      if (isAbort && endIntent === 'detach') {
        // Navigated away. The turn is still running server-side and the session
        // markers are untouched, so returning reattaches instead of finding a
        // truncated answer that was mistaken for a stop.
        if (!currentChatIdRef.current || currentChatIdRef.current === chatId) {
          setStreamingMessage(null);
        }
        return;
      }
      if (isAbort) {
        if (!isCurrentAuthGeneration(requestGeneration) || (currentChatIdRef.current && currentChatIdRef.current !== chatId)) {
          setStreamingMessage(null);
          return;
        }
        try {
          await documentProjector.settle('failed');
        } catch {}
        if (!isCurrentAuthGeneration(requestGeneration) || (currentChatIdRef.current && currentChatIdRef.current !== chatId)) {
          setStreamingMessage(null);
          return;
        }
        const stoppedContent = ensureArtifactReferences(
          ensureReportArtifactTerminalStatus(accumulatedContent, 'failed'),
          streamedArtifactIds,
        );
        const stoppedArtifact = projectArtifact(stoppedContent, {
          force: true,
          status: 'failed',
        });
        if (stoppedArtifact) {
          try {
            await persistArtifact(stoppedArtifact);
          } catch {}
        }
        if (stoppedContent.trim().length > 0) {
          setMessages(previous => [...previous, {
            id: assistantMessageId,
            role: 'assistant',
            content: stoppedContent,
            model: modelId,
            ...(streamedAttachments.length > 0 ? { attachments: [...streamedAttachments] } : {}),
          }]);
          // One writer per turn. An accepted stop makes the server persist the
          // partial it was writing — writing it here too is what left two
          // assistant bubbles behind — and a rejected one keeps generating and
          // writes its own answer. Only an ephemeral chat has no server to do it.
          if (isEphemeral) {
            void persistSettledTurn({
              chatId,
              content: stoppedContent,
              modelId,
              attachments: streamedAttachments,
              ephemeral: true,
            });
          }
        }
        setStreamingMessage(null);
        console.log('Stream stopped by user');
        return;
      }
      if (!isCurrentAuthGeneration(requestGeneration)) {
        return;
      }

      const isRealFailure = Boolean(error?.isHttpError || error?.isStreamError);

      // In non-ephemeral (cloud) mode or deep research, a client disconnection
      // is NOT an application failure — the background worker / Redis stream continues generating!
      if (!isRealFailure && (isResearch || !isEphemeral)) {
        console.info('[Paradox Stream] Client stream disconnected; background generation continues in Cloud.');
        setStreamingMessage(null);
        return;
      }

      console.error('Error generating response:', error);
      await documentProjector.settle('failed');
      if (!isCurrentAuthGeneration(requestGeneration)) {
        return;
      }
      const errorMessage = sanitizeClientErrorMessage(error);
      setError(errorMessage);
      accumulatedContent = ensureArtifactReferences(
        ensureReportArtifactTerminalStatus(accumulatedContent, 'failed'),
        streamedArtifactIds,
      );
      const failedArtifact = projectArtifact(accumulatedContent, {
        force: true,
        status: 'failed',
      });
      if (isResearch) {
        console.info('[Deep Research] Stream disconnected on client; background task continues on worker.');
        setStreamingMessage(null);
        return;
      }
      if (!isCurrentAuthGeneration(requestGeneration)) {
        return;
      }
      // Whatever reached the stream is the answer so far: keep it, and let the
      // error explain why it stopped.
      if (accumulatedContent.trim()) {
        setMessages(previous => [...previous, {
          id: assistantMessageId,
          role: 'assistant',
          content: accumulatedContent,
          model: modelId,
          ...(streamedAttachments.length > 0 ? { attachments: [...streamedAttachments] } : {}),
        }]);
        void persistSettledTurn({
          chatId,
          content: accumulatedContent,
          modelId,
          attachments: streamedAttachments,
          ephemeral: isEphemeral,
        });
      } else if (!isEphemeral) {
        await db.messages.delete(assistantMessageId).catch(() => {});
      }
      setStreamingMessage(null);

    } finally {
      setIsLoadingState(false);
      if (visibilityChangeHandler) {
        document.removeEventListener('visibilitychange', visibilityChangeHandler);
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }, [researchEnabledRef, selectedMcpIdsRef, setError, setMessages, setStreamingMessage, setIsLoadingState, triggerTitleGeneration]);

  return {
    handleStop,
    handleLocalStop,
    handleDetach,
    isLoading,
    isLoadingRef,
    runStreaming,
    setIsLoadingState,
    triggerTitleGeneration,
  };
}
