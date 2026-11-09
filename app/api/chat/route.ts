export const runtime = 'nodejs';
export const maxDuration = 3600; // 1 hour for long-running tool and MCP sessions

import { after } from 'next/server';
import { stepCountIs, streamText } from 'ai';
import { armStreamAbandon, registerActiveStream } from '@/lib/streaming/paradox-resumable-stream.server';
import { MODELS_REGISTRY, contextWindowTokens } from '@/lib/models';
import { formatMessagesForModel } from './_lib/messages';
import { pdfInputRefusal } from '@/lib/providers/pdf-input-guard.server';
import {
  buildProviderOptions,
  createChatModel,
} from './_lib/providers';
import { createChatStreamResponse } from './_lib/stream-response';
import { createStepPruner } from '@/lib/agent-loop/step-pruning';
import { createTurnDeadline, resolveTurnStepBudget } from '@/lib/agent-loop/turn-budget';
import { buildChatSystemPrompt } from './_lib/system-prompt';
import { buildChatTools } from './_lib/tools';
import { createTurnAttachments } from '@/lib/chat-attachments/turn-attachments';
import type { ProductId } from '@/lib/cloud/ids';
import { publishAssistantFile } from '@/lib/files/assistant-file.server';
import { describeSharedFile } from '@/lib/sandbox/attachments';
import type { ShareFileRequest } from '@/lib/sandbox/tools';
import { resolveComputerScope } from '@/lib/sandbox/scope.server';
import type { ChatRequestBody } from './_lib/types';
import { injectArtifactRequestContext } from './_lib/artifact-context';
import {
  credentialErrorResponse,
  providerKeysForResolvedCredential,
  resolveRequestModelCredential,
} from './_lib/model-credentials.server';
import {
  ChatExecutionAlreadyClaimedError,
  ChatExecutionValidationError,
} from '@/lib/chats/execution-contract';
import { ChatApiRequestError } from '@/lib/chats/pagination';
import {
  auditChatTurnCompleted,
  auditChatTurnStarted,
  auditRunCancelled,
} from '@/lib/security/cloud-audit.server';
import {
  chatRunExecutionService,
  type PreparedChatExecution,
} from '@/lib/chats/execution-service.server';
import {
  readChatTurnJson,
  requireChatSameOrigin,
} from '@/lib/chats/http.server';
import { ChatRepositoryError } from '@/lib/chats/repository';
import { RunRepositoryError } from '@/lib/runs/repository';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { streamLogger } from '@/lib/streaming/stream-logger';
import { hydrateConversationContext } from '@/lib/chats/server-context-hydration.server';

export async function POST(req: Request) {
  let execution: PreparedChatExecution | null = null;
  let executionStarted = false;
  let cloudExecutionRequested = false;
  let cleanupActiveStream: (() => Promise<void>) | null = null;
  let resolveCompletion: () => void = () => {};
  let disarmTurnAbandon: (() => void) | null = null;
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.chat',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    const rawBody = (await readChatTurnJson(req)) as ChatRequestBody & { isTemporary?: boolean };
    const isTemporary = req.headers.get('x-temporary-chat') === 'true' || Boolean(rawBody.isTemporary);
    let {
      chatId,
      cloudExecution,
      messages,
      model,
      systemPrompt,
      connectorInstallationIds,
      artifactContext,
    } = rawBody;

    const effectiveChatId = isTemporary ? undefined : (chatId || cloudExecution?.chatId);

    if (isTemporary) {
      // Server-side hard override: strictly block MCP connectors and cloud execution in temporary chat
      connectorInstallationIds = [];
      cloudExecution = undefined;
    }
    cloudExecutionRequested = Boolean(cloudExecution);
    if ((connectorInstallationIds?.length ?? 0) > 0) {
      requireChatSameOrigin(req);
    }

    console.log(
      `[CHAT] Request: model=${model}, messages=${messages?.length}, connectors=${connectorInstallationIds?.length || 0}`,
    );

    const modelConfig = MODELS_REGISTRY.find((candidate) => candidate.id === model);
    if (!modelConfig) {
      console.error(`[CHAT] Model not found: ${model}`);
      return new Response(JSON.stringify({ error: `Unsupported model: ${model}` }), {
        status: 400,
      });
    }

    if (cloudExecution) {
      requireChatSameOrigin(req);
      execution = await chatRunExecutionService.prepare(
        cloudExecution,
        modelConfig.id,
        modelConfig.provider,
      );
    }

    let aiModel: any;
    let modelApiKey: string | null = null;
    try {
      const credential = await resolveRequestModelCredential(
        req,
        modelConfig.provider,
        execution?.context,
      );
      modelApiKey = typeof credential.apiKey === 'string' ? credential.apiKey : null;
      aiModel = createChatModel(
        modelConfig,
        providerKeysForResolvedCredential(
          modelConfig.provider,
          credential.apiKey,
        ),
      );
    } catch (error: any) {
      if (execution) throw error;
      const credentialResponse = credentialErrorResponse(error);
      if (credentialResponse) return credentialResponse;
      console.error(`[CHAT] Model creation failed: ${error.message}`);
      return new Response(
        JSON.stringify({ error: 'The requested model service could not be initialized.' }),
        { status: 400 },
      );
    }

    const conversationMessages = execution
      ? execution.messages
      : await hydrateConversationContext({
          chatId: effectiveChatId,
          incomingMessages: messages || [],
          isTemporary,
          context: security.context,
          modelId: model,
        });

    const pdfRefusal = await pdfInputRefusal({
      apiKey: modelApiKey,
      messages: conversationMessages,
      model: modelConfig,
    });
    if (pdfRefusal) {
      console.warn(`[CHAT] Refusing a request with PDFs: ${pdfRefusal}`);
      return new Response(JSON.stringify({ error: pdfRefusal }), { status: 402 });
    }

    const formattedMessages = injectArtifactRequestContext(
      formatMessagesForModel(conversationMessages, model),
      execution ? undefined : artifactContext,
    );
    streamLogger.logFormattedMessages(formattedMessages);

    const computerScope = await resolveComputerScope(effectiveChatId);

    // Files the agent produces are stored against the chat as they are made, so
    // the tools that hand something back only exist where a message can keep it.
    const turnAttachments = createTurnAttachments();
    const shareFile = !isTemporary && computerScope
      ? async (file: ShareFileRequest) => {
          const published = await publishAssistantFile({
            actorContext: security.context,
            bytes: file.bytes,
            chatId: (effectiveChatId ?? null) as ProductId | null,
            filename: file.filename,
            metadata: file.metadata,
            mimeType: file.mimeType,
          });
          const descriptor = describeSharedFile({
            fileId: published.fileId,
            mimeType: published.mimeType,
            name: published.name,
            size: published.size,
          });
          turnAttachments.add(descriptor);
          return descriptor;
        }
      : undefined;

    const {
      tools,
      canUseTools,
      canUseSearchTools,
      canCreateArtifacts,
      canUseComputer,
    } = await buildChatTools({
      allowArtifactCreation: !execution,
      computerScope,
      connectorInstallationIds,
      modelConfig,
      shareFile,
    });
    const finalSystemPrompt = buildChatSystemPrompt({
      systemPrompt,
      modelConfig,
      canUseSearchTools,
      canCreateArtifacts,
      canUseComputer,
    });

    const turnStartedAt = Date.now();
    const turnStepBudget = resolveTurnStepBudget({ canUseTools });

    const toolsConfig =
      Object.keys(tools).length > 0
        ? {
            tools,
            toolChoice: 'auto' as const,
            stopWhen: [stepCountIs(turnStepBudget), createTurnDeadline(turnStartedAt)],
            prepareStep: createStepPruner({
              contextTokens: contextWindowTokens(modelConfig) ?? undefined,
            }),
            onStepFinish: ({ text, toolCalls, toolResults, finishReason }: any) => {
              console.log(
                `[CHAT Step Finish] reason=${finishReason}, textLength=${text?.length || 0}, toolCalls=${toolCalls?.length || 0}, toolResults=${toolResults?.length || 0}`,
              );
            },
          }
        : {};

    console.log(
      `[CHAT] Starting streamText with tools: ${Object.keys(toolsConfig).join(', ') || 'none'} (step budget ${turnStepBudget})`,
    );

    const providerOptions = buildProviderOptions(modelConfig, model, canUseTools);
    if (execution) {
      execution = await chatRunExecutionService.start(execution);
      executionStarted = true;
      await auditChatTurnStarted(req, security.context, {
        attempt: execution.attempt,
        chatId: execution.chatId,
        runId: execution.runId,
      });
    }
    const streamId = crypto.randomUUID();
    const turnAbortController = new AbortController();

    if (effectiveChatId) {
      cleanupActiveStream = await registerActiveStream(
        effectiveChatId,
        streamId,
        turnAbortController,
        model,
      );
    }

    // A reader that leaves mid-turn (reload, navigation, closed tab) does not
    // stop the generation by itself: the turn is resumable, so it keeps going
    // for a grace period and stops if nobody comes back. Pressing Stop travels
    // the control channel and aborts at once, without this window.
    const stopTurnIfNoReaderReturns = () => {
      disarmTurnAbandon?.();
      disarmTurnAbandon = armStreamAbandon({
        chatId: effectiveChatId,
        streamId,
        abortController: turnAbortController,
        // A temporary chat never registers its stream, so nothing else can
        // tell a finished turn from a running one; aborting a finished turn
        // is a no-op, so the timer may fire either way.
        ...(effectiveChatId ? {} : { isStillGenerating: () => true }),
      });
    };
    req.signal.addEventListener('abort', stopTurnIfNoReaderReturns, { once: true });

    const streamCompletionPromise = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });

    after(async () => {
      await streamCompletionPromise;
    });

    const result = streamText({
      model: aiModel,
      messages: formattedMessages,
      system: finalSystemPrompt || undefined,
      maxRetries: 2,
      includeRawChunks: true,
      ...toolsConfig,
      providerOptions,
      abortSignal: turnAbortController.signal,
    });

    const streamResponse = createChatStreamResponse({
      result,
      aiModel,
      formattedMessages,
      finalSystemPrompt,
      providerOptions,
      chatId: effectiveChatId,
      actorContext: security.context,
      attachments: turnAttachments,
      isTemporary,
      streamId,
      model,
      turnStepBudget,
      turnStartedAt,
      abortSignal: turnAbortController.signal,
      onConsumerDetached: stopTurnIfNoReaderReturns,
      onStreamFinished: async () => {
        disarmTurnAbandon?.();
        disarmTurnAbandon = null;
        try {
          if (cleanupActiveStream) {
            await cleanupActiveStream();
          }
        } finally {
          resolveCompletion();
        }
      },
      ...(execution
        ? {
            lifecycle: {
              onCompleted: async (content: string, bytes: number) => {
                const receipt = await chatRunExecutionService.complete(
                  execution!,
                  content,
                  bytes,
                );
                await auditChatTurnCompleted(req, security.context, {
                  attempt: receipt.attempt,
                  chatId: execution!.chatId,
                  outcome: 'succeeded',
                  replayed: receipt.replayed,
                  runId: execution!.runId,
                });
                return receipt;
              },
              onFailed: async (content: string, bytes: number) => {
                const receipt = await chatRunExecutionService.fail(
                  execution!,
                  content,
                  bytes,
                );
                await auditChatTurnCompleted(req, security.context, {
                  attempt: receipt.attempt,
                  chatId: execution!.chatId,
                  outcome: 'failed',
                  replayed: receipt.replayed,
                  runId: execution!.runId,
                });
                return receipt;
              },
              onInterrupted: async (content: string, bytes: number) => {
                const receipt = await chatRunExecutionService.interrupt(
                  execution!,
                  content,
                  bytes,
                );
                await Promise.all([
                  auditChatTurnCompleted(req, security.context, {
                    attempt: receipt.attempt,
                    chatId: execution!.chatId,
                    outcome: 'cancelled',
                    replayed: receipt.replayed,
                    runId: execution!.runId,
                  }),
                  auditRunCancelled(req, security.context, {
                    attempt: receipt.attempt,
                    operation: 'chat',
                    replayed: receipt.replayed,
                    runId: execution!.runId,
                  }),
                ]);
                return receipt;
              },
            },
          }
        : {}),
    });
    if (isTemporary) {
      streamResponse.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      streamResponse.headers.set('CDN-Cache-Control', 'no-store');
      streamResponse.headers.set('Surrogate-Control', 'no-store');
      streamResponse.headers.set('X-Paradox-Temporary', 'true');
    }
    return streamResponse;
  } catch (error: any) {
    if (cleanupActiveStream) {
      await cleanupActiveStream().catch(() => {});
    }
    resolveCompletion();
    if (execution && !(error instanceof ChatExecutionAlreadyClaimedError)) {
      try {
        const receipt = executionStarted
          ? await chatRunExecutionService.fail(execution, '', 0)
          : await chatRunExecutionService.failBeforeStart(execution);
        await auditChatTurnCompleted(req, execution.context, {
          attempt: receipt.attempt,
          chatId: execution.chatId,
          outcome: 'failed',
          replayed: receipt.replayed,
          runId: execution.runId,
        });
      } catch (transitionError) {
        console.error('[CHAT] Failed to persist setup failure:', transitionError);
      }
    }
    const executionResponse = chatExecutionErrorResponse(error);
    if (executionResponse) return executionResponse;
    const credentialResponse = credentialErrorResponse(error);
    if (credentialResponse) return credentialResponse;
    console.error('[CHAT] Top-level error:', error);
    if (cloudExecutionRequested) {
      return Response.json(
        {
          code: 'CHAT_EXECUTION_FAILED',
          error: 'The cloud chat execution could not be started.',
          retryable: true,
        },
        { status: 500 },
      );
    }
    return new Response(
      JSON.stringify({ error: 'An unexpected error occurred while processing the chat request.' }),
      { status: 500 },
    );
  }
}

function chatExecutionErrorResponse(error: unknown): Response | null {
  if (error instanceof ChatApiRequestError) {
    return Response.json(
      { code: error.code, error: error.message, retryable: error.retryable },
      { status: error.status },
    );
  }
  if (
    error instanceof ChatExecutionValidationError ||
    error instanceof ChatExecutionAlreadyClaimedError
  ) {
    return Response.json(
      { code: error.code, error: error.message, retryable: error.retryable },
      { status: error.status },
    );
  }
  if (error instanceof ChatRepositoryError || error instanceof RunRepositoryError) {
    const status = error.code.endsWith('FORBIDDEN')
      ? 403
      : error.code.endsWith('NOT_FOUND')
        ? 404
        : error.code.endsWith('CONFLICT') || error.code.endsWith('INVALID_STATE')
          ? 409
          : 503;
    return Response.json(
      { code: error.code, error: error.message, retryable: error.retryable },
      { status },
    );
  }
  return null;
}
