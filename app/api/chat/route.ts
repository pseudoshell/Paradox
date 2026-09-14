export const runtime = 'nodejs';

import { stepCountIs, streamText } from 'ai';
import { MODELS_REGISTRY } from '@/lib/models';
import { formatMessagesForModel } from './_lib/messages';
import {
  buildProviderOptions,
  createChatModel,
  readSearchRequestHeaders,
} from './_lib/providers';
import { createChatStreamResponse } from './_lib/stream-response';
import { buildChatSystemPrompt } from './_lib/system-prompt';
import { buildChatTools } from './_lib/tools';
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
import {
  auditChatTurnCompleted,
  auditChatTurnStarted,
  auditRunCancelled,
} from '@/lib/security/cloud-audit.server';
import {
  chatRunExecutionService,
  type PreparedChatExecution,
} from '@/lib/chats/execution-service.server';
import { requireChatSameOrigin } from '@/lib/chats/http.server';
import { ChatRepositoryError } from '@/lib/chats/repository';
import { RunRepositoryError } from '@/lib/runs/repository';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export async function POST(req: Request) {
  let execution: PreparedChatExecution | null = null;
  let executionStarted = false;
  let cloudExecutionRequested = false;
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.chat',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    const rawBody = (await req.json()) as ChatRequestBody & { isTemporary?: boolean };
    const isTemporary = req.headers.get('x-temporary-chat') === 'true' || Boolean(rawBody.isTemporary);
    let {
      cloudExecution,
      messages,
      model,
      systemPrompt,
      connectorInstallationIds,
      artifactContext,
    } = rawBody;

    if (isTemporary) {
      // Server-side hard override: strictly block MCP connectors and cloud execution in temporary chat
      connectorInstallationIds = [];
      cloudExecution = undefined;
    }
    cloudExecutionRequested = Boolean(cloudExecution);
    const requestHeaders = readSearchRequestHeaders(req);
    if ((connectorInstallationIds?.length ?? 0) > 0) {
      requireChatSameOrigin(req);
    }

    console.log(
      `[CHAT] Request: model=${model}, messages=${messages?.length}, search=${req.headers.get('x-search-enabled')}, connectors=${connectorInstallationIds?.length || 0}`,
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
      if (
        requestHeaders.searchEnabled ||
        (connectorInstallationIds?.length ?? 0) > 0 ||
        (artifactContext?.length ?? 0) > 0
      ) {
        throw new ChatExecutionValidationError(
          'This cloud chat execution mode is not available for tool-backed turns yet.',
        );
      }
      execution = await chatRunExecutionService.prepare(
        cloudExecution,
        modelConfig.id,
        modelConfig.provider,
      );
    }

    let aiModel: any;
    try {
      const credential = await resolveRequestModelCredential(
        req,
        modelConfig.provider,
        execution?.context,
      );
      aiModel = createChatModel(
        modelConfig,
        providerKeysForResolvedCredential(
          modelConfig.provider,
          credential.apiKey,
        ),
        {
          searchEnabled: requestHeaders.searchEnabled,
        },
      );
    } catch (error: any) {
      if (execution) throw error;
      const credentialResponse = credentialErrorResponse(error);
      if (credentialResponse) return credentialResponse;
      console.error(`[CHAT] Model creation failed: ${error.message}`);
      return new Response(JSON.stringify({ error: error.message }), { status: 400 });
    }

    const formattedMessages = injectArtifactRequestContext(
      formatMessagesForModel(execution?.messages || messages || []),
      execution ? undefined : artifactContext,
    );
    console.log(
      '[CHAT formattedMessages]',
      JSON.stringify(
        formattedMessages.map((message: any) => ({
          role: message.role,
          contentType: typeof message.content,
          snippet:
            typeof message.content === 'string'
              ? message.content.substring(0, 80)
              : 'parts',
        })),
        null,
        2,
      ),
    );

    const {
      tools,
      canUseTools,
      canUseSearchTools,
      canCreateArtifacts,
    } = await buildChatTools({
      allowArtifactCreation: !execution,
      connectorInstallationIds,
      modelConfig,
      searchEnabled: requestHeaders.searchEnabled,
    });
    const finalSystemPrompt = buildChatSystemPrompt({
      systemPrompt,
      modelConfig,
      canUseSearchTools,
      canCreateArtifacts,
    });

    const toolsConfig =
      Object.keys(tools).length > 0
        ? {
            tools,
            toolChoice: 'auto' as const,
            maxSteps: 5,
            stopWhen: stepCountIs(5),
            onStepFinish: ({ text, toolCalls, toolResults, finishReason }: any) => {
              console.log(
                `[CHAT Step Finish] reason=${finishReason}, textLength=${text?.length || 0}, toolCalls=${toolCalls?.length || 0}, toolResults=${toolResults?.length || 0}`,
              );
            },
          }
        : {};

    console.log(
      `[CHAT] Starting streamText with tools: ${Object.keys(toolsConfig).join(', ') || 'none'}`,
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
    const result = streamText({
      model: aiModel,
      messages: formattedMessages,
      system: finalSystemPrompt || undefined,
      maxRetries: 2,
      includeRawChunks: true,
      ...toolsConfig,
      providerOptions,
      ...(execution ? { abortSignal: req.signal } : {}),
    });

    const streamResponse = createChatStreamResponse({
      result,
      aiModel,
      formattedMessages,
      finalSystemPrompt,
      providerOptions,
      ...(execution
        ? {
            abortSignal: req.signal,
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
      JSON.stringify({ error: error.message || 'Internal server error' }),
      { status: 500 },
    );
  }
}

function chatExecutionErrorResponse(error: unknown): Response | null {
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
