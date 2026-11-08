"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { isActionableFailureMessage } from '@/lib/providers/provider-failures';
import { streamChatContent } from '@/lib/chat-client';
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
import { appendCloudMessage, renameCloudChat, reserveCloudResearchTurn } from '@/lib/chats/client';
import { cancelCloudRun, streamCloudRunEvents } from '@/lib/runs/client';
import { setChatMemoryCache } from '@/lib/chats/memory-cache';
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
  searchEnabledRef: MutableRefObject<boolean>;
  researchEnabledRef: MutableRefObject<boolean>;
  selectedMcpIdsRef: MutableRefObject<string[]>;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  isIncognito?: boolean;
}

export function useChatStreaming({
  chatId,
  searchEnabledRef,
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

  const currentChatIdRef = useRef(chatId);
  useEffect(() => {
    currentChatIdRef.current = chatId;
  }, [chatId]);

  const setIsLoadingState = useCallback((value: boolean) => {
    setIsLoading(value);
    isLoadingRef.current = value;
  }, []);

  const handleLocalStop = useCallback(() => {
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {}
      abortControllerRef.current = null;
    }
    setIsLoadingState(false);
  }, [setIsLoadingState]);

  const handleStop = useCallback(() => {
    if (chatId) {
      fetch(`/api/chat/${encodeURIComponent(chatId)}/stop`, { method: 'POST' }).catch((err) => {
        console.warn('Failed to stop cloud chat stream:', err);
      });
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(`paradox:active-turn:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-model:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-user-message:${chatId}`);
      }
    }
    if (activeRunIdRef.current) {
      cancelCloudRun(activeRunIdRef.current).catch((err) => {
        console.warn('Failed to cancel cloud run:', err);
      });
      activeRunIdRef.current = null;
    }
    handleLocalStop();
  }, [chatId, handleLocalStop]);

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
    const webSearchEnabled = searchEnabledRef.current;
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

      // Files the agent shares arrive as they are produced, so a screenshot
      // lands in the message while the turn is still writing.
      const streamedAttachments: SharedFileDescriptor[] = [];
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
      let completionResult: { messageId?: string; position?: number } | void = undefined;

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
              webSearchEnabled,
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
        completionResult = await streamChatContent(
          payload,
          modelId,
          modelCredentialPreference,
          webSearchEnabled,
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
      }

      if (visibilityChangeHandler) {
        document.removeEventListener('visibilitychange', visibilityChangeHandler);
        visibilityChangeHandler = null;
      }
      if (flushRafId !== null) cancelAnimationFrame(flushRafId);
      if (flushTimerId !== null) clearTimeout(flushTimerId);

      let finalContent = ensureArtifactReferences(accumulatedContent, streamedArtifactIds);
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
        return;
      }

      // 1. Instant UI completion: finalize state immediately so cursor vanishes and action bar reveals with zero delay
      let serverPosition: number | undefined = completionResult?.position;
      let authoritativeUpdatedAt: string | undefined;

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
            cloudUpdatedAt: authoritativeUpdatedAt || new Date().toISOString(),
            hasMore: false,
            messages: updated,
            oldestPosition: updated[0]?.position ?? null,
            modelId,
          });
        }
        return updated;
      });
      setStreamingMessage(null);
      setIsLoadingState(false);

      if (typeof window !== 'undefined' && chatId) {
        sessionStorage.removeItem(`paradox:active-turn:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-model:${chatId}`);
        sessionStorage.removeItem(`paradox:active-turn-user-message:${chatId}`);
        sessionStorage.setItem(`paradox:selected-model:${chatId}`, modelId);
      }

      // 2. Asynchronous background persistence — never blocks UI responsiveness
      void (async () => {
        try {
          await documentProjector.settle();
          const finalArtifact = projectArtifact(finalContent, { force: true });
          if (finalArtifact) await persistArtifact(finalArtifact);

          if (finalContent && finalContent.trim().length > 0 && !isResearch && !isEphemeral) {
            if (!completionResult?.messageId) {
              try {
                const cloudResult: any = await appendCloudMessage(chatId, {
                  role: 'assistant',
                  content: finalContent,
                  modelId,
                  ...(streamedAttachments.length > 0
                    ? { attachmentDescriptors: [...streamedAttachments] as unknown as Record<string, unknown>[] }
                    : {}),
                });
                if (!isCurrentAuthGeneration(requestGeneration)) return;
                serverPosition = typeof cloudResult?.message?.position === 'number' ? cloudResult.message.position : undefined;
                const cloudUpdatedAt = cloudResult?.message?.updatedAt || cloudResult?.message?.createdAt;
                if (cloudUpdatedAt) {
                  authoritativeUpdatedAt = String(cloudUpdatedAt);
                  await db.chats.update(chatId, {
                    cloudUpdatedAt: authoritativeUpdatedAt,
                    lastSyncedAt: Date.now(),
                    updatedAt: Date.now(),
                    modelMode: modelId,
                  }).catch(() => {});
                }
              } catch (err) {
                console.warn('Cloud assistant appendMessage failed, cached locally:', err);
              }
            }
          }

          if (!isEphemeral) {
            await db.chats.update(chatId, { updatedAt: Date.now(), modelMode: modelId }).catch(() => {});
            try {
              const existing = await db.messages
                .where('chatId')
                .equals(chatId)
                .reverse()
                .first();
              const sharedFiles = streamedAttachments.length > 0 ? [...streamedAttachments] : undefined;
              if (existing && existing.role === 'assistant' && !existing.content) {
                await db.messages.update(existing.id!, {
                  content: finalContent,
                  model: modelId,
                  ...(sharedFiles ? { attachments: sharedFiles } : {}),
                });
              } else if (
                !existing ||
                existing.role !== 'assistant' ||
                existing.content.trim() !== finalContent.trim()
              ) {
                await db.messages.add({
                  chatId,
                  content: finalContent,
                  createdAt: Date.now(),
                  role: 'assistant',
                  model: modelId,
                  ...(sharedFiles ? { attachments: sharedFiles } : {}),
                });
              }
            } catch {
              // Ignore best-effort cache write errors
            }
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
          if (!isCurrentAuthGeneration(requestGeneration) || (currentChatIdRef.current && currentChatIdRef.current !== chatId)) {
            setStreamingMessage(null);
            return;
          }
          setMessages(previous => [...previous, {
            id: assistantMessageId,
            role: 'assistant',
            content: stoppedContent,
          }]);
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
      if (!isEphemeral) {
        console.info('[Paradox Stream] Client stream disconnected; background generation continues in Cloud Redis.');
        setStreamingMessage(null);
        return;
      }
      if (isEphemeral) {
        if (accumulatedContent.trim()) {
          setMessages(previous => [...previous, {
            id: assistantMessageId,
            role: 'assistant',
            content: accumulatedContent,
            model: modelId,
          }]);
        }
        setStreamingMessage(null);
        return;
      }
      if (accumulatedContent.trim()) {
        try {
          await appendCloudMessage(chatId, { role: 'assistant', content: accumulatedContent, modelId });
        } catch (err) {
          console.warn('Cloud assistant appendMessage failed on stream error:', err);
        }
        if (!isCurrentAuthGeneration(requestGeneration)) {
          return;
        }
        setMessages(previous => [...previous, {
          id: assistantMessageId,
          role: 'assistant',
          content: accumulatedContent,
          model: modelId,
        }]);
        setStreamingMessage(null);
        await db.chats.update(chatId, { updatedAt: Date.now() });
      } else {
        if (!isCurrentAuthGeneration(requestGeneration)) {
          return;
        }
        setStreamingMessage(null);
        await db.messages.delete(assistantMessageId);
      }

    } finally {
      setIsLoadingState(false);
      if (visibilityChangeHandler) {
        document.removeEventListener('visibilitychange', visibilityChangeHandler);
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }, [researchEnabledRef, searchEnabledRef, selectedMcpIdsRef, setError, setMessages, setStreamingMessage, setIsLoadingState, triggerTitleGeneration]);

  return {
    handleStop,
    handleLocalStop,
    isLoading,
    isLoadingRef,
    runStreaming,
    setIsLoadingState,
    triggerTitleGeneration,
  };
}
