import { jsonSchema } from 'ai';
import {
  ARTIFACT_TOOL_NAME,
  createArtifactDocumentTool,
} from '@/lib/artifacts/tool';
import type { ModelConfig } from '@/lib/models';
import { createComputerTools, type ComputerToolOptions } from '@/lib/sandbox/tools';
import type { ComputerScope } from '@/lib/sandbox/types';
import { requireServerActorContext } from '@/lib/auth/server';
import type { ProductId } from '@/lib/cloud/ids';
import { ChatExecutionValidationError } from '@/lib/chats/execution-contract';
import { connectorToolRepository } from '@/lib/connectors/tool-repository.server';
import { connectorMcpExecutionService } from '@/lib/connectors/mcp-execution.server';
import { cloudConnectorRepository } from '@/lib/connectors/repository.server';
import {
  ConnectorToolBindingError,
  createModelConnectorToolName,
  MAX_BOUND_CONNECTOR_TOOLS,
  parseSelectedConnectorIds,
} from '@/lib/connectors/chat-tool-binding';
import { getPlatformCredentialStore } from '@/lib/credentials/platform-credentials.server';
import {
  createBrowsePageTool,
  createMapWebsiteTool,
  createWebSearchTool,
} from '@/lib/tools/web-search';
import { createScreenshotPageTool } from '@/lib/tools/page-screenshot';
import type { SearchKeys } from './types';

interface BuildChatToolsOptions {
  allowArtifactCreation?: boolean;
  computerScope?: ComputerScope | null;
  connectorInstallationIds?: string[];
  modelConfig: ModelConfig;
  /** Publishes bytes the computer produces as a file the chat can show. */
  shareFile?: ComputerToolOptions['shareFile'];
}

interface ChatToolsResult {
  tools: Record<string, any>;
  canUseTools: boolean;
  canUseSearchTools: boolean;
  canScreenshotPages: boolean;
  canCreateArtifacts: boolean;
  canUseComputer: boolean;
}

function cleanMcpToolOutput(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(cleanMcpToolOutput);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, cleanMcpToolOutput(item)]),
    );
  }
  return value;
}

/**
 * Search-provider keys resolve from deployment-held platform credentials —
 * the same source of truth as the research pipeline. Browser-supplied keys
 * are never trusted.
 */
export function resolvePlatformSearchKeys(): SearchKeys {
  const store = getPlatformCredentialStore();
  const availability = store.availability().search;
  return {
    tavilyKey: availability.tavily ? store.resolveSearchProvider('tavily') : null,
    exaKey: availability.exa ? store.resolveSearchProvider('exa') : null,
    firecrawlKey: availability.firecrawl ? store.resolveSearchProvider('firecrawl') : null,
  };
}

// The chat search chain is Exa, then Firecrawl; a Tavily key alone no longer
// gives the model a working web search.
function hasAnySearchKey(searchKeys: SearchKeys): boolean {
  return Boolean(searchKeys.exaKey || searchKeys.firecrawlKey);
}

export function modelSupportsCustomTools(modelConfig: ModelConfig): boolean {
  if (modelConfig.provider === 'perplexity') return false;
  if (modelConfig.tags.includes('Tool Use')) return true;
  if (modelConfig.provider === 'google' || modelConfig.provider === 'mistral') return true;
  if (modelConfig.id.includes('nemotron-3.5-lightning') || modelConfig.id.includes('mini-4b')) {
    return false;
  }
  return true;
}

async function bindMcpTools(
  tools: Record<string, any>,
  rawInstallationIds: string[] | undefined,
  modelConfig: ModelConfig,
): Promise<void> {
  if (!rawInstallationIds?.length) return;
  if (!modelSupportsCustomTools(modelConfig)) {
    throw new ChatExecutionValidationError(
      `The selected model (${modelConfig.name}) does not support external tools or connected apps. Please switch to a tool-capable model (such as Claude, Gemini, GPT, or Mistral) to use connected apps.`,
    );
  }
  let installationIds: ProductId[];
  try {
    installationIds = parseSelectedConnectorIds(rawInstallationIds);
  } catch (error) {
    if (!(error instanceof ConnectorToolBindingError)) throw error;
    throw new ChatExecutionValidationError(
      error.message,
    );
  }
  const context = await requireServerActorContext();
  let toolCount = 0;

  for (const [connectorIndex, installationId] of Array.from(installationIds.entries())) {
    const installation = await cloudConnectorRepository.readInstallation(
      context,
      installationId,
    );
    const connectorTools = await connectorToolRepository.list(context, installationId);
    if (connectorTools.length === 0) {
      throw new ChatExecutionValidationError(
        `Connected app "${installation.catalogId}" has no synced tools available. Please sync tools in the Apps view before using it in chat.`,
      );
    }
    for (const [toolIndex, connectorTool] of Array.from(connectorTools.entries())) {
      toolCount += 1;
      if (toolCount > MAX_BOUND_CONNECTOR_TOOLS) {
        throw new ChatExecutionValidationError(
          'The selected connectors expose too many tools for one chat turn.',
        );
      }
      const modelToolName = createModelConnectorToolName(
        installation.catalogId,
        connectorIndex,
        toolIndex,
        connectorTool.name,
      );
      tools[modelToolName] = {
        description: connectorTool.description
          || `Use the connected app tool ${connectorTool.name}.`,
        inputSchema: jsonSchema(connectorTool.inputSchema),
        execute: async (args: Record<string, unknown>) => cleanMcpToolOutput(
          (await connectorMcpExecutionService.execute({
            arguments: args,
            installationId,
            schemaHash: connectorTool.schemaHash,
            toolName: connectorTool.name,
          })).result,
        ),
      };
    }
  }
}

export async function buildChatTools({
  allowArtifactCreation = true,
  computerScope,
  connectorInstallationIds,
  modelConfig,
  shareFile,
}: BuildChatToolsOptions): Promise<ChatToolsResult> {
  const resolvedSearchKeys = resolvePlatformSearchKeys();
  // Search is always offered to models that can call tools; the model decides
  // per turn whether the question needs the web.
  const canUseSearchTools =
    modelSupportsCustomTools(modelConfig) && hasAnySearchKey(resolvedSearchKeys);
  const canCreateArtifacts =
    allowArtifactCreation && modelSupportsCustomTools(modelConfig);
  const canUseComputer =
    Boolean(computerScope) && modelSupportsCustomTools(modelConfig);
  const tools: Record<string, any> = {};

  if (canUseSearchTools) {
    tools.webSearch = createWebSearchTool(resolvedSearchKeys);
    tools.browsePage = createBrowsePageTool(resolvedSearchKeys);
    tools.mapWebsite = createMapWebsiteTool(resolvedSearchKeys);
  }
  // A capture is a scrape with a picture instead of markdown, so it rides the
  // same Firecrawl credential and the same file pipeline as the computer's.
  const canScreenshotPages = canUseSearchTools
    && Boolean(resolvedSearchKeys.firecrawlKey)
    && Boolean(shareFile);
  if (canScreenshotPages && shareFile) {
    tools.screenshotPage = createScreenshotPageTool({
      keys: resolvedSearchKeys,
      shareFile,
    });
  }
  if (canCreateArtifacts) tools[ARTIFACT_TOOL_NAME] = createArtifactDocumentTool();
  if (canUseComputer && computerScope) {
    Object.assign(tools, createComputerTools(computerScope, { shareFile }));
  }
  await bindMcpTools(tools, connectorInstallationIds, modelConfig);

  return {
    tools,
    canUseTools: Object.keys(tools).length > 0,
    canUseSearchTools,
    canScreenshotPages,
    canCreateArtifacts,
    canUseComputer,
  };
}
