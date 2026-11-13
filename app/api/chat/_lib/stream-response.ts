import { streamText } from 'ai';
import { createArtifactId } from '@/lib/artifacts/identity';
import { serializeArtifactReference } from '@/lib/artifacts/reference';
import { describeComputerAction } from '@/lib/sandbox/step-label';
import type { ArtifactStreamEvent } from '@/lib/artifacts/stream';
import {
  ARTIFACT_TOOL_NAME,
  artifactRequestSchema,
  type ArtifactRequest,
} from '@/lib/artifacts/tool';
import {
  CHAT_STREAM_PROTOCOL,
  encodeChatStreamComment,
  encodeChatStreamPing,
  encodeChatStreamContent,
  encodeChatStreamArtifact,
  encodeChatStreamError,
} from '@/lib/streaming/chat-stream-protocol';
import { SearchTaskStreamTracker } from '@/lib/streaming/search-task-stream';
import { turnCheckpointRepository } from '@/lib/streaming/turn-checkpoint.server';
import { streamLogger } from '@/lib/streaming/stream-logger';
import {
  DurableChatOutput,
  isChatStreamInterruption,
} from '@/lib/chats/execution-contract';
import {
  normalizeExternalSourceUrl,
  normalizeSourceCollection,
} from '@/lib/research/source-normalization';
import type { ActorContext } from '@/lib/auth/context';
import { cloudArtifactPersistenceService } from '@/lib/artifacts/cloud/service.server';
import {
  buildPerplexitySearchResults,
  extractTitleFromMarkdown,
  findCitations,
  findSearchResults,
  getFriendlyTitleFromUrl,
} from './source-utils';
import type { SearchResultData } from './types';
import { streamArtifactDocument } from './artifact-writer';
import { encodeChatStreamAttachment } from '@/lib/streaming/chat-stream-protocol';
import {
  publishStreamChunk,
  publishStreamChunks,
  touchStreamLiveness,
  finishStreamPublishing,
  abortStreamPublishing,
  encodeDoneFrame,
} from '@/lib/streaming/paradox-resumable-stream.server';
import type { TurnAttachments } from '@/lib/chat-attachments/turn-attachments';
import { attachFilesToMessage, releaseUnattachedFiles } from '@/lib/files/message-attachments.server';
import {
  TURN_TIME_BUDGET_MS,
  formatTurnLimitMarker,
  isTurnBudgetExhausted,
} from '@/lib/agent-loop/turn-budget';
import { describeProviderFailure } from '@/lib/providers/provider-failures';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import { chatMessageRepository } from '@/lib/chats/repository.server';
import { parseAppendMessageCommand } from '@/lib/chats/validation';
import { createProductId } from '@/lib/cloud/ids';

interface CreateChatStreamResponseOptions {
  abortSignal?: AbortSignal;
  /** The files this turn shares, so they reach the reader as they are produced. */
  attachments?: TurnAttachments;
  result: any;
  aiModel: any;
  formattedMessages: any[];
  finalSystemPrompt: string;
  providerOptions?: any;
  lifecycle?: ChatStreamLifecycle;
  chatId?: string;
  actorContext?: ActorContext;
  isTemporary?: boolean;
  streamId?: string;
  model?: string;
  /** The step budget the loop ran under, so exhaustion can be reported. */
  turnStepBudget?: number;
  turnStartedAt?: number;
  onStreamFinished?: () => Promise<void>;
}

interface ChatStreamLifecycle {
  onCompleted(content: string, bytes: number): Promise<unknown>;
  onFailed(content: string, bytes: number): Promise<unknown>;
  onInterrupted(content: string, bytes: number): Promise<unknown>;
}

interface QueuedArtifact {
  artifactId: string;
  request: ArtifactRequest;
}


/** One Redis round trip carries every frame produced in this window. */
const REDIS_PUBLISH_WINDOW_MS = 25;

export function createChatStreamResponse({
  abortSignal,
  result,
  aiModel,
  formattedMessages,
  finalSystemPrompt,
  providerOptions,
  lifecycle,
  chatId,
  actorContext,
  isTemporary,
  streamId,
  model,
  turnStepBudget,
  turnStartedAt,
  onStreamFinished,
  attachments,
}: CreateChatStreamResponseOptions): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let isControllerClosed = false;
      const durableOutput = new DurableChatOutput();
      let chunkSequence = 0;
      // Durable progress, independent of Redis: a reader tails this row when the
      // buffer is unavailable, and a sweep recovers the turn from it if this
      // process dies before it can persist the answer itself.
      const checkpointEnabled = Boolean(chatId && streamId && actorContext && !isTemporary);
      let checkpointChain: Promise<void> = Promise.resolve();
      let lastCheckpointAt = 0;
      const writeTurnCheckpoint = (force = false) => {
        if (!checkpointEnabled) return;
        const now = Date.now();
        if (!force && now - lastCheckpointAt < 2000) return;
        lastCheckpointAt = now;
        const content = durableOutput.toString();
        checkpointChain = checkpointChain
          .then(() => turnCheckpointRepository.save(chatId!, streamId!, content))
          .catch((error) => console.warn('[Paradox Stream] Checkpoint write failed:', error));
      };
      if (checkpointEnabled) {
        checkpointChain = checkpointChain
          .then(() => turnCheckpointRepository.begin({
            actorId: actorContext!.actorId,
            chatId: chatId!,
            modelId: model ?? null,
            streamId: streamId!,
            workspaceId: actorContext!.workspaceId,
          }))
          .catch((error) => console.warn('[Paradox Stream] Checkpoint open failed:', error));
      }
      let isStreamError = false;
      let redisPublishChain: Promise<void> = Promise.resolve();
      let pendingRedisChunks: { chunk: string; sequenceNumber?: number }[] = [];
      let redisFlushTimer: ReturnType<typeof setTimeout> | null = null;
      const rawFailureMessage = (error: unknown): string =>
    String((error as { message?: unknown } | null)?.message ?? error ?? '');

  const safeEnqueue = (data: string) => {
        let framedData = data;
        let seq: number | undefined;
        if (!data.startsWith(':')) {
          seq = chunkSequence++;
          if (!data.startsWith('id:')) {
            framedData = `id: ${seq}\n${data}`;
          }
        }
        if (!isControllerClosed) {
          try {
            controller.enqueue(encoder.encode(framedData));
          } catch {
            isControllerClosed = true;
          }
        }
        if (chatId && streamId && !isTemporary && !data.startsWith(':')) {
          writeTurnCheckpoint();
          pendingRedisChunks.push({ chunk: framedData, sequenceNumber: seq });
          // Coalesce frames into a short window: a model emits hundreds of tiny
          // deltas a second, and one Redis round trip per delta is latency the
          // reader pays for and money the bill carries.
          if (redisFlushTimer === null) {
            redisFlushTimer = setTimeout(() => {
              redisFlushTimer = null;
              redisPublishChain = redisPublishChain.then(flushPendingChunks).catch((err) => {
                console.warn('[Paradox Stream] Error buffering chunk to Redis:', err);
              });
            }, REDIS_PUBLISH_WINDOW_MS);
          }
        }
      };
      /** Sends everything buffered in one pipelined write. */
      const flushPendingChunks = async (): Promise<void> => {
        if (!chatId || !streamId || pendingRedisChunks.length === 0) return;
        const batch = pendingRedisChunks;
        pendingRedisChunks = [];
        await publishStreamChunks(chatId, streamId, batch);
      };

      const emit = (content: string) => {
        durableOutput?.append(content);
        safeEnqueue(encodeChatStreamContent(content));
      };
      const emitTransient = (content: string) =>
        safeEnqueue(encodeChatStreamContent(content));
      const emitArtifact = (artifact: ArtifactStreamEvent) =>
        safeEnqueue(encodeChatStreamArtifact(artifact));
      /**
       * Writes what the model produced as the assistant message. Every ending
       * goes through here — completed, stopped, failed — so a turn is saved
       * once, under the content it actually reached, and a partial answer is
       * never thrown away. The repository refuses an identical repeat, so a
       * stop that races the completion cannot double-write the same text.
       */
      const persistAssistantTurn = async (
        content: string,
        phase: 'completed' | 'interrupted' | 'failed',
      ): Promise<void> => {
        if (isTemporary || !isUuidChatId || !actorContext || !chatId) return;
        const trimmed = content.trim();
        if (trimmed.length === 0) return;

        try {
          const command = parseAppendMessageCommand(
            {
              chatId,
              role: 'assistant',
              content: trimmed,
              modelId: model ?? undefined,
              attachmentDescriptors: sharedDescriptors(),
            },
            createProductId(),
          );
          const saved = await chatMessageRepository.appendMessage(actorContext, command);
          persistedMessageId = saved.id;
          persistedPosition = saved.position;
          await persistSharedFiles(saved.id);
          console.log(
            `[CHAT Server] Persisted ${phase} assistant message ${saved.id} (position ${saved.position}) for chat ${chatId}`,
          );
        } catch (saveErr) {
          console.warn(`[CHAT Server] Failed to persist ${phase} assistant message:`, saveErr);
        }
      };

      const emitAttachment = (attachment: SharedFileDescriptor) => {
        safeEnqueue(encodeChatStreamAttachment(attachment));
        // A capture ends with the picture being shared, which takes its own
        // moment: the tool call happened, then the file landed.
        // A capture is either our own tool or the computer's screenshot call.
        const followedCapture = lastTaskStepLabel.startsWith('Capturing ')
          || lastTaskStepLabel.startsWith('Executing screenshot');
        if (!followedCapture) return;
        const kind = attachment.category === 'image' ? 'image' : 'file';
        emitSearchTaskStart(`Sharing ${kind}`, undefined, `attachment:${attachment.fileId}`);
      };
      attachments?.setEmitter(emitAttachment);

      /**
       * Binds the files shared during the turn to the message that carries
       * them. Best effort: a file that misses the bind stays unbound and is
       * cleaned up with its reservation, which must never fail the answer.
       */
      const sharedDescriptors = (): SharedFileDescriptor[] => [...(attachments?.list ?? [])];
      const persistSharedFiles = async (messageId?: string | null) => {
        const descriptors = sharedDescriptors();
        if (!messageId || descriptors.length === 0) return;
        if (isTemporary || !isUuidChatId || !actorContext || !chatId) return;
        try {
          await attachFilesToMessage({
            actorContext,
            chatId,
            descriptors,
            messageId,
          });
        } catch (error) {
          console.error('[CHAT] Shared files were not attached to the message:', error);
        }
      };
      const emitComment = (label: string, paddingLength = 0) =>
        safeEnqueue(encodeChatStreamComment(label, paddingLength));

      // Force immediate header flush to prevent proxy and middleware buffering.
      emitComment('padding', 4096);

      // Keep the connection alive during long-running search and MCP calls.
      // A liveness frame the reader can see, plus the same mark in Redis: a
      // resumed client has to be able to tell "still generating" from "gone".
      const heartbeatInterval = setInterval(() => {
        safeEnqueue(encodeChatStreamPing());
        if (chatId && streamId && !isTemporary) {
          void touchStreamLiveness(chatId, streamId);
        }
      }, 15000);


      let hasThinkingStarted = false;
      let isReasoningDeltaActive = false;
      let sawReasoningDelta = false;
      let gotSearchResults = false;
      let gotTextAfterSearch = false;
      let lastSearchResultData: SearchResultData | null = null;
      /** The step just recorded, so a file handed back can be shown as its own. */
      let lastTaskStepLabel = '';
      let repetitionBuffer = '';
      let repetitionCount = 0;
      const orderedCitationUrls = new Set<string>();
      const harvestedSourcesMap = new Map<string, { content?: string; title?: string }>();
      const queuedArtifacts: QueuedArtifact[] = [];
      const searchTaskStream = new SearchTaskStreamTracker();
      let persistedMessageId: string | undefined;
      let persistedPosition: number | undefined;
      const isUuidChatId =
        typeof chatId === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          chatId,
        );
      const emitSearchTaskStart = (label: string, toolCallId?: string, fallbackKey?: string) => {
        const marker = searchTaskStream.start({ label, toolCallId, fallbackKey });
        if (marker) {
          lastTaskStepLabel = label;
          emit(marker);
        }
      };

      try {
        for await (const part of result.fullStream) {
          streamLogger.logPartType(part.type);
          if (part.type === 'reasoning-delta') {
            streamLogger.logReasoningDelta(part.text);
            sawReasoningDelta = true;
            if (!hasThinkingStarted) {
              emit('<think>');
              hasThinkingStarted = true;
              isReasoningDeltaActive = true;
            }
            emit(part.text);
          } else if (part.type === 'text-delta') {
            streamLogger.logTextDelta(part.text);
            if (hasThinkingStarted && isReasoningDeltaActive) {
              emit('</think>');
              hasThinkingStarted = false;
              isReasoningDeltaActive = false;
            }

            const text = part.text;
            if (text.includes('<think>')) {
              hasThinkingStarted = true;
              isReasoningDeltaActive = false;
            }
            if (text.includes('</think>')) {
              hasThinkingStarted = false;
              isReasoningDeltaActive = false;
            }

            if (text === repetitionBuffer && repetitionBuffer.length > 0) {
              repetitionCount++;
              if (repetitionCount > 5) {
                continue;
              }
            } else {
              repetitionBuffer = text;
              repetitionCount = 0;
            }

            emit(text);
            if (gotSearchResults && text.trim().length > 0) {
              gotTextAfterSearch = true;
            }
          } else if (part.type === 'tool-input-delta') {
            streamLogger.logToolInputDelta((part as any).delta);
          } else if (part.type === 'tool-call') {
            streamLogger.logToolCall(part.toolName, part, (part as any).input);
            if (hasThinkingStarted) {
              emit('</think>');
              hasThinkingStarted = false;
              isReasoningDeltaActive = false;
            }

            if (part.toolName === ARTIFACT_TOOL_NAME) {
              const parsedRequest = artifactRequestSchema.safeParse((part as any).input);
              if (parsedRequest.success && queuedArtifacts.length === 0) {
                const artifactId = createArtifactId();
                queuedArtifacts.push({ artifactId, request: parsedRequest.data });
                emitArtifact({
                  type: 'start',
                  artifactId,
                  kind: 'markdown-document',
                  title: parsedRequest.data.title,
                });
                emit(serializeArtifactReference(artifactId));
              } else if (parsedRequest.success) {
                console.warn(
                  '[Artifact] Ignoring an additional createArtifactDocument call in the same assistant turn.',
                );
              }
              continue;
            }

            if (part.toolName === 'webSearch') {
              const toolInput = (part as any).input || {};
              const query = typeof toolInput === 'string' ? toolInput : toolInput.query || '';
              if (query) {
                streamLogger.logEnqueuedSearch('webSearch', query);
                emitSearchTaskStart(query, (part as any).toolCallId);
              } else {
                streamLogger.logWarnEmptyToolQuery(toolInput);
              }
            } else if (part.toolName === 'browsePage') {
              const toolInput = (part as any).input || {};
              const url = toolInput.url || '';
              if (url) {
                streamLogger.logEnqueuedSearch('browsePage', url);
                emitSearchTaskStart(`Reading ${url}`, (part as any).toolCallId);
              }
            } else if (part.toolName === 'screenshotPage') {
              const toolInput = (part as any).input || {};
              const url = typeof toolInput.url === 'string' ? toolInput.url : '';
              emitSearchTaskStart(
                url ? `Capturing ${url}` : 'Capturing page',
                (part as any).toolCallId,
              );
            } else if (part.toolName === 'mapWebsite') {
              const toolInput = (part as any).input || {};
              const url = toolInput.url || '';
              if (url) {
                streamLogger.logEnqueuedSearch('mapWebsite', url);
                emitSearchTaskStart(`Mapping ${url}`, (part as any).toolCallId);
              }
            } else {
              const toolName = part.toolName;
              const computerDetail = describeComputerAction(toolName, (part as any).input);
              streamLogger.logEnqueuedSearch(toolName);
              emitSearchTaskStart(
                computerDetail
                  ? `Executing ${toolName}: ${computerDetail}...`
                  : `Executing ${toolName}...`,
                (part as any).toolCallId,
              );
            }
          } else if (part.type === 'tool-result') {
            streamLogger.logToolResult(part.toolName, part);
            if (hasThinkingStarted) {
              emit('</think>');
              hasThinkingStarted = false;
              isReasoningDeltaActive = false;
            }

            if (part.toolName === 'webSearch') {
              const toolResult =
                (part as any).output || (part as any).result || { query: '', results: [] };
              const normalizedResults = normalizeSourceCollection(
                Array.isArray(toolResult.results) ? toolResult.results : [],
              );
              console.log(
                `[CHAT] Tool result data results count: ${normalizedResults.length}`,
              );
              if (normalizedResults.length > 0) {
                const normalizedToolResult = { ...toolResult, results: normalizedResults };
                emitSearchTaskStart(
                  typeof toolResult.query === 'string' && toolResult.query.trim()
                    ? toolResult.query
                    : 'Search the web',
                  (part as any).toolCallId,
                );
                emit(`<search-results>${JSON.stringify(normalizedToolResult)}</search-results>`);
                gotSearchResults = true;
                lastSearchResultData = normalizedToolResult;
              }
            } else if (part.toolName === 'screenshotPage') {
              const toolResult = (part as any).output || (part as any).result || {};
              const url = typeof toolResult.url === 'string' ? toolResult.url : '';
              // Backfills the step when the provider skipped its tool-call event,
              // the same way a search result can.
              emitSearchTaskStart(
                url ? `Capturing ${url}` : 'Capturing page',
                (part as any).toolCallId,
              );
            } else if (part.toolName === 'browsePage') {
              const toolResult =
                (part as any).output || (part as any).result || { url: '', content: '' };
              if (toolResult.url) {
                emitSearchTaskStart(`Reading ${toolResult.url}`, (part as any).toolCallId);
                const title = extractTitleFromMarkdown(
                  toolResult.content,
                  getFriendlyTitleFromUrl(toolResult.url),
                );
                const searchResult: SearchResultData = {
                  query: toolResult.url,
                  results: [
                    {
                      title,
                      url: toolResult.url,
                      content: (toolResult.content || '').substring(0, 1500),
                    },
                  ],
                };
                emit(`<search-results>${JSON.stringify(searchResult)}</search-results>`);
                gotSearchResults = true;
                lastSearchResultData = searchResult;
              }
            } else if (part.toolName === 'mapWebsite') {
              const toolResult =
                (part as any).output || (part as any).result || { url: '', links: [] };
              if (toolResult.url) {
                emitSearchTaskStart(`Mapping ${toolResult.url}`, (part as any).toolCallId);
                let hostname = 'Website';
                try {
                  hostname = new URL(toolResult.url).hostname.replace('www.', '');
                } catch {}

                const mockResultsList = (toolResult.links || []).map((linkUrl: string) => ({
                  title: getFriendlyTitleFromUrl(linkUrl),
                  url: linkUrl,
                  content: `Discovered subpage of ${new URL(linkUrl).hostname} via website mapping: ${linkUrl}`,
                }));

                if (mockResultsList.length === 0) {
                  mockResultsList.push({
                    title: `Explored Website - ${hostname}`,
                    url: toolResult.url,
                    content: 'No additional subpages discovered.',
                  });
                }

                const searchResult: SearchResultData = {
                  query: toolResult.url,
                  results: mockResultsList.slice(0, 10),
                };
                emit(`<search-results>${JSON.stringify(searchResult)}</search-results>`);
                gotSearchResults = true;
                lastSearchResultData = searchResult;
              }
            }
          } else if (part.type === 'raw') {
            let rawData = (part as any).rawValue || (part as any).value || (part as any).chunk;
            if (typeof rawData === 'string') {
              try {
                rawData = JSON.parse(rawData);
              } catch {}
            }
            if (rawData && typeof rawData === 'object') {
              // Some OpenAI-compatible providers (e.g. NVIDIA Nemotron) stream
              // reasoning as a separate reasoning_content field instead of
              // inline <think> tags or SDK-level reasoning deltas. Harvest it
              // from the raw chunks unless the SDK is already surfacing it.
              let reasoningContent: string | undefined;
              if (Array.isArray((rawData as any).choices)) {
                const rawDelta = (rawData as any).choices[0]?.delta;
                reasoningContent = rawDelta?.reasoning_content
                  ?? rawDelta?.reasoning
                  ?? rawDelta?.thought;
              } else if (
                (rawData as any).type === 'response.reasoning_summary_text.delta' ||
                (rawData as any).type === 'response.reasoning.delta'
              ) {
                reasoningContent =
                  typeof (rawData as any).delta === 'string'
                    ? (rawData as any).delta
                    : (rawData as any).delta?.text;
              } else if ((rawData as any).item?.type === 'reasoning') {
                reasoningContent =
                  typeof (rawData as any).delta === 'string'
                    ? (rawData as any).delta
                    : (rawData as any).delta?.text;
              } else if (typeof (rawData as any).reasoning_content === 'string') {
                reasoningContent = (rawData as any).reasoning_content;
              } else if (typeof (rawData as any).reasoning === 'string') {
                reasoningContent = (rawData as any).reasoning;
              }

              if (
                typeof reasoningContent === 'string'
                && reasoningContent.length > 0
                && !sawReasoningDelta
              ) {
                if (!hasThinkingStarted) {
                  emit('<think>');
                  hasThinkingStarted = true;
                  isReasoningDeltaActive = true;
                }
                emit(reasoningContent);
              }

              const citations = findCitations(rawData);
              if (citations) {
                for (const url of citations) {
                  const normalizedUrl = normalizeExternalSourceUrl(url);
                  if (normalizedUrl) {
                    orderedCitationUrls.add(normalizedUrl);
                  }
                }
              }

              const searchResults = findSearchResults(rawData);
              if (searchResults) {
                for (const item of searchResults) {
                  const normalizedUrl = normalizeExternalSourceUrl(item.url);
                  if (normalizedUrl) {
                    const existing = harvestedSourcesMap.get(normalizedUrl);
                    harvestedSourcesMap.set(normalizedUrl, {
                      title: item.title || existing?.title,
                      content: item.content || existing?.content,
                    });
                  }
                }
              }
            }
          } else if (part.type === 'error') {
            if (hasThinkingStarted) {
              emit('</think>');
              hasThinkingStarted = false;
              isReasoningDeltaActive = false;
            }
            console.error('[Stream Error Part]:', part.error);
            throw part.error instanceof Error
              ? part.error
              : new Error('The model stream failed.');
          } else if (part.type === 'abort') {
            const interruption = new Error('The model stream was interrupted.');
            interruption.name = 'ChatStreamInterruptedError';
            throw interruption;
          }
        }

        if (hasThinkingStarted) {
          emit('</think>');
        }

        // The loop can end with the model still asking for tools, which means
        // the step budget ended the turn mid-work. Say so on the message rather
        // than letting the timeline claim the task completed.
        if (turnStepBudget !== undefined) {
          const [finishReason, steps] = await Promise.all([
            result.finishReason,
            result.steps,
          ]);
          if (isTurnBudgetExhausted(finishReason)) {
            const outOfTime = turnStartedAt !== undefined
              && Date.now() - turnStartedAt >= TURN_TIME_BUDGET_MS;
            const marker = formatTurnLimitMarker({
              budget: turnStepBudget,
              reason: outOfTime ? 'time' : 'steps',
              steps: steps.length,
            });
            emit(`\n\n${marker}`);
            console.log(
              outOfTime
                ? `[CHAT] Turn stopped on the time budget after ${steps.length} steps.`
                : `[CHAT] Turn stopped at the ${turnStepBudget}-step budget after ${steps.length} steps.`,
            );
          }
        }

        if (orderedCitationUrls.size > 0 || harvestedSourcesMap.size > 0) {
          const perplexityResults = buildPerplexitySearchResults(
            orderedCitationUrls,
            harvestedSourcesMap,
          );
          console.log(
            `[CHAT] Emitting ${perplexityResults.length} rich Perplexity sources to client`,
          );
          emitSearchTaskStart('Perplexity Search', undefined, 'provider-native-search');
          emit(
            `<search-results>${JSON.stringify({
              query: 'Perplexity Search',
              results: perplexityResults,
            })}</search-results>`,
          );
        }

        if (gotSearchResults && !gotTextAfterSearch && lastSearchResultData) {
          console.log('[Safety Net] Model finished after search without text. Making follow-up call...');
          try {
            const searchContext = lastSearchResultData.results
              .map(
                (searchResult, index) =>
                  `[${index + 1}] ${searchResult.title} (${searchResult.url})\n${searchResult.content}`,
              )
              .join('\n\n');

            const followUpMessages = [
              ...formattedMessages,
              {
                role: 'assistant' as const,
                content: `I searched the web for "${lastSearchResultData.query}" and found these results:\n\n${searchContext}`,
              },
              {
                role: 'user' as const,
                content:
                  'Now synthesize the search results above into a comprehensive, well-structured answer with inline citations formatted as Markdown links (e.g., [domain.com](url)). Be thorough and informative.',
              },
            ];

            const followUp = streamText({
              ...(abortSignal ? { abortSignal } : {}),
              model: aiModel,
              messages: followUpMessages,
              system: finalSystemPrompt || undefined,
              maxRetries: 1,
            });
            for await (const part of followUp.fullStream) {
              if (part.type === 'text-delta') emit(part.text);
            }
          } catch (followUpError) {
            console.error('[Safety Net] Follow-up call failed:', followUpError);
            try {
              const fallbackText = `\n\nHere's what I found:\n\n${lastSearchResultData.results
                .map(
                  (searchResult) =>
                    `- **${searchResult.title}**: ${searchResult.content.substring(0, 200)}... [${new URL(searchResult.url).hostname.replace('www.', '')}](${searchResult.url})`,
                )
                .join('\n')}`;
              emit(fallbackText);
            } catch {
              emit('\n\nSearch completed but I encountered an error generating a summary.');
            }
          }
        }

        for (const queuedArtifact of queuedArtifacts) {
          let artifactContent = '';
          const isUuidChatId =
            typeof chatId === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              chatId,
            );

          try {
            await streamArtifactDocument({
              model: aiModel,
              messages: formattedMessages,
              request: queuedArtifact.request,
              providerOptions,
              onDelta: (delta) => {
                artifactContent += delta;
                emitArtifact({
                  type: 'delta',
                  artifactId: queuedArtifact.artifactId,
                  delta,
                });
              },
            });
            emitArtifact({
              type: 'complete',
              artifactId: queuedArtifact.artifactId,
            });

            if (
              !isTemporary &&
              isUuidChatId &&
              actorContext &&
              artifactContent.trim().length > 0
            ) {
              try {
                await cloudArtifactPersistenceService.create(
                  {
                    artifactId: queuedArtifact.artifactId,
                    chatId,
                    title: queuedArtifact.request.title,
                    kind: 'markdown-document',
                    status: 'complete',
                    content: artifactContent,
                    contentFormat: 'markdown',
                    idempotencyKey: crypto.randomUUID(),
                    artifactMetadata: {},
                    versionMetadata: {},
                  },
                  actorContext,
                );
                console.log(
                  `[Artifact Cloud] Persisted artifact ${queuedArtifact.artifactId} to cloud for chat ${chatId}`,
                );
              } catch (cloudPersistenceError) {
                console.warn(
                  '[Artifact Cloud] Failed to persist completed artifact to cloud:',
                  cloudPersistenceError,
                );
              }
            }
          } catch (artifactError) {
            console.error('[Artifact Writer Error]:', artifactError);
            emitArtifact({
              type: 'error',
              artifactId: queuedArtifact.artifactId,
              message: artifactError instanceof Error
                ? artifactError.message
                : 'The artifact could not be completed.',
            });

            if (
              !isTemporary &&
              isUuidChatId &&
              actorContext
            ) {
              try {
                await cloudArtifactPersistenceService.create(
                  {
                    artifactId: queuedArtifact.artifactId,
                    chatId,
                    title: queuedArtifact.request.title,
                    kind: 'markdown-document',
                    status: 'failed',
                    content: artifactContent || '',
                    contentFormat: 'markdown',
                    idempotencyKey: crypto.randomUUID(),
                    artifactMetadata: {
                      error: artifactError instanceof Error
                        ? artifactError.message
                        : 'The artifact could not be completed.',
                    },
                    versionMetadata: {},
                  },
                  actorContext,
                );
                console.log(
                  `[Artifact Cloud] Persisted failed artifact ${queuedArtifact.artifactId} to cloud for chat ${chatId}`,
                );
              } catch (cloudPersistenceError) {
                console.warn(
                  '[Artifact Cloud] Failed to persist failed artifact to cloud:',
                  cloudPersistenceError,
                );
              }
            }
          }
        }

        console.log(
          `[CHAT] Stream completed. gotSearchResults=${gotSearchResults}, gotTextAfterSearch=${gotTextAfterSearch}`,
        );
        if (lifecycle && durableOutput) {
          try {
            const receipt = await lifecycle.onCompleted(
              durableOutput.toString(),
              durableOutput.byteLength,
            );
            persistedMessageId = (receipt as any)?.outputMessageId;
            persistedPosition = (receipt as any)?.outputMessagePosition;
            await persistSharedFiles(persistedMessageId);
          } catch (persistenceError) {
            console.error('[CHAT] Completion persistence failed:', persistenceError);
            safeEnqueue(encodeChatStreamError('The response completed, but could not be saved.'));
          }
        } else if (durableOutput) {
          await persistAssistantTurn(durableOutput.toString(), 'completed');
        }

        if (!persistedMessageId && attachments && attachments.list.length > 0 && actorContext) {
          await releaseUnattachedFiles({
            actorContext,
            descriptors: attachments.list,
          }).catch(() => undefined);
        }

        safeEnqueue(
          encodeDoneFrame({
            messageId: persistedMessageId,
            position: persistedPosition,
          }),
        );
      } catch (error) {
        const interrupted = isChatStreamInterruption(error, abortSignal);
        isStreamError = !interrupted;
        console.error('[Stream Exception]:', error);
        if (lifecycle && durableOutput) {
          try {
            await (interrupted ? lifecycle.onInterrupted : lifecycle.onFailed)(
              durableOutput.toString(),
              durableOutput.byteLength,
            );
          } catch (persistenceError) {
            console.error('[CHAT] Terminal persistence failed:', persistenceError);
          }
          if (!interrupted) {
            safeEnqueue(encodeChatStreamError(describeProviderFailure(rawFailureMessage(error))));
          }
        } else {
          // A failed turn is still work the reader watched arrive, so the text
          // that reached the stream is kept either way; a real failure adds the
          // error frame on top of it.
          if (durableOutput) {
            await persistAssistantTurn(
              durableOutput.toString(),
              interrupted ? 'interrupted' : 'failed',
            );
          }
          if (!interrupted) {
            try {
              safeEnqueue(encodeChatStreamError(describeProviderFailure(rawFailureMessage(error))));
            } catch {}
          }
        }
      } finally {
        clearInterval(heartbeatInterval);
        isControllerClosed = true;
        if (chatId && streamId && !isTemporary) {
          try {
            // The tail of the buffer has to land before the closing frame does.
            if (redisFlushTimer !== null) {
              clearTimeout(redisFlushTimer);
              redisFlushTimer = null;
            }
            redisPublishChain = redisPublishChain.then(flushPendingChunks).catch(() => undefined);
            await redisPublishChain;
            if (isStreamError) {
              await abortStreamPublishing(
                chatId,
                streamId,
                'The model response could not be completed. Please try again.',
                chunkSequence++,
              );
            } else {
              await finishStreamPublishing(
                chatId,
                streamId,
                {
                  messageId: persistedMessageId,
                  position: persistedPosition,
                },
                chunkSequence++,
              );
            }
          } catch {}
        }
        if (checkpointEnabled) {
          try {
            await checkpointChain;
            await turnCheckpointRepository.clear(chatId!, streamId!);
          } catch (error) {
            console.warn('[Paradox Stream] Checkpoint cleanup failed:', error);
          }
        }
        if (onStreamFinished) {
          try {
            await onStreamFinished();
          } catch {}
        }
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Transfer-Encoding': 'chunked',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Content-Encoding': 'none',
      'X-Paradox-Stream-Protocol': CHAT_STREAM_PROTOCOL,
      ...(streamId ? { 'X-Paradox-Stream-Id': streamId } : {}),
      ...(model ? { 'X-Paradox-Stream-Model': model } : {}),
    },
  });
}
