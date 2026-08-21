"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { streamChatContent } from '@/lib/chat-client';
import { db } from '@/lib/db';
import { updateMessageContentById } from '@/hooks/use-chat-history';
import type { ApiKeys } from '@/hooks/use-api-keys';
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

import type { ChatMessage } from '../_lib/types';



interface UseChatStreamingOptions {
  chatId: string | null;
  apiKeys: ApiKeys;
  searchEnabledRef: MutableRefObject<boolean>;
  researchEnabledRef: MutableRefObject<boolean>;
  selectedMcpIdsRef: MutableRefObject<string[]>;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setStreamingMessage: Dispatch<SetStateAction<ChatMessage | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
}

function getStoredKey(keys: ApiKeys, name: keyof ApiKeys, storageKey: string) {
  return keys[name] || localStorage.getItem(storageKey);
}

export function useChatStreaming({
  chatId,
  apiKeys,
  searchEnabledRef,
  researchEnabledRef,
  selectedMcpIdsRef,
  setMessages,
  setStreamingMessage,
  setError,
}: UseChatStreamingOptions) {

  const [isLoading, setIsLoading] = useState(() => (
    typeof window !== 'undefined' && chatId
      ? Boolean(sessionStorage.getItem(`pending-stream-${chatId}`))
      : false
  ));
  const isLoadingRef = useRef(isLoading);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const apiKeysRef = useRef(apiKeys);

  useEffect(() => {
    apiKeysRef.current = apiKeys;
  }, [apiKeys]);

  const setIsLoadingState = useCallback((value: boolean) => {
    setIsLoading(value);
    isLoadingRef.current = value;
  }, []);

  const handleStop = useCallback(() => {
    if (activeRunIdRef.current) {
      cancelCloudRun(activeRunIdRef.current).catch((err) => {
        console.warn('Failed to cancel cloud run:', err);
      });
      activeRunIdRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoadingState(false);
  }, [setIsLoadingState]);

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
    const currentKeys = apiKeysRef.current;
    const keys = {
      exaApiKey: getStoredKey(currentKeys, 'exaApiKey', 'exa-api-key'),
      firecrawlApiKey: getStoredKey(currentKeys, 'firecrawlApiKey', 'firecrawl-api-key'),
      geminiApiKey: getStoredKey(currentKeys, 'geminiApiKey', 'gemini-api-key'),
      inceptionApiKey: getStoredKey(currentKeys, 'inceptionApiKey', 'inception-api-key'),
      mistralApiKey: getStoredKey(currentKeys, 'mistralApiKey', 'mistral-api-key'),
      nvidiaApiKey: getStoredKey(currentKeys, 'nvidiaApiKey', 'nvidia-api-key'),
      perplexityApiKey: getStoredKey(currentKeys, 'perplexityApiKey', 'perplexity-api-key'),
      tavilyApiKey: getStoredKey(currentKeys, 'tavilyApiKey', 'tavily-api-key'),
      zenmuxApiKey: getStoredKey(currentKeys, 'zenmuxApiKey', 'zenmux-api-key'),
    };
    const isSearch = searchEnabledRef.current || localStorage.getItem('search-enabled') === 'true';
    const isResearch = researchEnabledRef.current || localStorage.getItem('research-enabled') === 'true';

    const activeModel = MODELS_REGISTRY.find(model => model.id === modelId) || MODELS_REGISTRY[0];
    const modelCredentialPreference: ModelCredentialPreference = getModelCredentialPreference(
      activeModel.provider,
    );
    const key = activeModel.provider === 'google'
      ? keys.geminiApiKey
      : activeModel.provider === 'mistral'
        ? keys.mistralApiKey
        : activeModel.provider === 'perplexity'
          ? keys.perplexityApiKey
          : activeModel.provider === 'nvidia'
            ? keys.nvidiaApiKey
            : activeModel.provider === 'inception'
              ? keys.inceptionApiKey
              : keys.zenmuxApiKey;

    if (isResearch && modelCredentialPreference.source === 'byok' && !key) {
      setError(`Please set your API key in the settings to use ${activeModel.name}`);
      setIsLoadingState(false);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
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
    const documentProjector = createArtifactStreamProjector({
      chatId,
      messageId: assistantMessageId,
    });
    const streamedArtifactIds = new Set<string>();
    let artifactPersistenceQueue = Promise.resolve();

    const persistArtifact = (bundle: ArtifactBundle): Promise<void> => {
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
      const userAssistantHistory = history.filter(
        (msg): msg is ChatMessage & { role: 'user' | 'assistant' } =>
          msg.role === 'user' || msg.role === 'assistant',
      );
      const historyPruned = pruneChatHistory(userAssistantHistory, 500, 4);
      const payload = [
        ...historyPruned,
        { content: userMsg.content, images: userMsg.images, pdfs: userMsg.pdfs, role: userMsg.role },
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
        if (!pendingFlush) return;
        pendingFlush = false;
        const content = accumulatedContent;
        setStreamingMessage(previous => {
          if (!previous) return { id: assistantMessageId, role: 'assistant', content };
          if (previous.content === content) return previous;
          return { ...previous, content };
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

      let selectedConnectorIds = selectedMcpIdsRef.current;
      if (selectedConnectorIds.length === 0 && chatId) {
        const stored = localStorage.getItem(`paradox_active_mcp_${chatId}`);
        if (stored) {
          try {
            const parsed: unknown = JSON.parse(stored);
            if (Array.isArray(parsed)) {
              selectedConnectorIds = parsed.filter(
                (value): value is string => typeof value === 'string',
              );
            }
          } catch (error) {
            console.error('Failed to parse active connector selection:', error);
          }
        }
      }

      accumulatedContent = '';

      if (isResearch && chatId) {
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
              keys,
              modelCredentialPreference,
              isSearch,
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
            );
          } else {
            throw researchErr;
          }
        }
      } else {
        await streamChatContent(
          payload,
          modelId,
          keys,
          modelCredentialPreference,
          isSearch,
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
        );
      }

      await documentProjector.settle();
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
      const finalArtifact = projectArtifact(finalContent, { force: true });
      if (finalArtifact) await persistArtifact(finalArtifact);
      if (finalContent && finalContent.trim().length > 0 && !isResearch) {
        try {
          await appendCloudMessage(chatId, { role: 'assistant', content: finalContent });
        } catch (err) {
          console.warn('Cloud assistant appendMessage failed, cached locally:', err);
        }
      }

      await updateMessageContentById(assistantMessageId, finalContent);
      await db.chats.update(chatId, { updatedAt: Date.now() });


      setMessages(previous => [...previous, {
        id: assistantMessageId,
        role: 'assistant',
        content: finalContent,
      }]);
      setStreamingMessage(null);
      if (history.length === 0) {
        void triggerTitleGeneration(chatId, userMsg.content, modelId);
      }
    } catch (error: any) {
      const isAbort = error?.name === 'AbortError'
        || error?.message === 'Aborted'
        || String(error?.message || '').toLowerCase().includes('abort');
      if (isAbort) {
        await documentProjector.settle('failed');
        const stoppedContent = ensureArtifactReferences(
          ensureReportArtifactTerminalStatus(accumulatedContent, 'failed'),
          streamedArtifactIds,
        );
        const stoppedArtifact = projectArtifact(stoppedContent, {
          force: true,
          status: 'failed',
        });
        if (stoppedArtifact) {
          await persistArtifact(stoppedArtifact);
          await updateMessageContentById(assistantMessageId, stoppedContent);
          setMessages(previous => [...previous, {
            id: assistantMessageId,
            role: 'assistant',
            content: stoppedContent,
          }]);
          setStreamingMessage(null);
        }
        console.log('Stream stopped by user');
        return;
      }
      console.error('Error generating response:', error);
      await documentProjector.settle('failed');
      const errorMessage = error instanceof Error
        ? error.message
        : 'Failed to generate response. Please try again.';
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
      if (accumulatedContent.trim()) {
        accumulatedContent += `\n\n⚠️ Connection Error: ${errorMessage}`;
        try {
          await appendCloudMessage(chatId, { role: 'assistant', content: accumulatedContent });
        } catch (err) {
          console.warn('Cloud assistant appendMessage failed on stream error:', err);
        }
        setMessages(previous => [...previous, {
          id: assistantMessageId,
          role: 'assistant',
          content: accumulatedContent,
        }]);
        setStreamingMessage(null);
        await updateMessageContentById(assistantMessageId, accumulatedContent);
        await db.chats.update(chatId, { updatedAt: Date.now() });
      } else {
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
    isLoading,
    isLoadingRef,
    runStreaming,
    setIsLoadingState,
    triggerTitleGeneration,
  };
}
