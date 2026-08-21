import { jsonSchema } from 'ai';
import {
  ARTIFACT_TOOL_NAME,
  createArtifactDocumentTool,
} from '@/lib/artifacts/tool';
import type { ModelConfig } from '@/lib/models';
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
import { classifyConnectorToolRisk } from '@/lib/connectors/tool-risk';
import {
  createBrowsePageTool,
  createMapWebsiteTool,
  createWebSearchTool,
} from '@/lib/tools/web-search';
import type { SearchKeys } from './types';

interface BuildChatToolsOptions {
  allowArtifactCreation?: boolean;
  allowStateChangingConnectorActions?: boolean;
  connectorInstallationIds?: string[];
  modelConfig: ModelConfig;
  searchEnabled: boolean;
  searchKeys: SearchKeys;
}

const STATE_CHANGING_ACTION_REFUSAL = {
  blocked: 'confirmation-required' as const,
  reason:
    'State-changing app actions are disabled for this conversation. '
    + 'Tell the user to enable "App actions" in the composer if they want this action performed.',
};

interface ChatToolsResult {
  tools: Record<string, any>;
  canUseTools: boolean;
  canUseSearchTools: boolean;
  canCreateArtifacts: boolean;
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

function resolveSearchKeys(searchKeys: SearchKeys): SearchKeys {
  return {
    tavilyKey: searchKeys.tavilyKey || process.env.TAVILY_API_KEY,
    exaKey: searchKeys.exaKey || process.env.EXA_API_KEY,
    firecrawlKey: searchKeys.firecrawlKey || process.env.FIRECRAWL_API_KEY,
  };
}

function hasAnySearchKey(searchKeys: SearchKeys): boolean {
  return Boolean(searchKeys.tavilyKey || searchKeys.exaKey || searchKeys.firecrawlKey);
}

export function modelSupportsCustomTools(modelConfig: ModelConfig): boolean {
  return modelConfig.provider !== 'perplexity' || modelConfig.id.includes('/');
}

async function bindMcpTools(
  tools: Record<string, any>,
  rawInstallationIds: string[] | undefined,
  modelConfig: ModelConfig,
  allowStateChangingActions: boolean,
): Promise<void> {
  if (!modelSupportsCustomTools(modelConfig) || !rawInstallationIds?.length) return;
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
      const isStateChanging = classifyConnectorToolRisk(
        connectorTool.name,
        connectorTool.description,
      ) === 'state-changing';

      // Prompt-injection boundary: the model chooses when to call connector
      // tools, so state-changing tools require explicit per-turn user consent.
      tools[modelToolName] = {
        description: connectorTool.description
          || `Use the connected app tool ${connectorTool.name}.`,
        inputSchema: jsonSchema(connectorTool.inputSchema),
        execute: isStateChanging && !allowStateChangingActions
          ? async () => STATE_CHANGING_ACTION_REFUSAL
          : async (args: Record<string, unknown>) => cleanMcpToolOutput(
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
  allowStateChangingConnectorActions = false,
  connectorInstallationIds,
  modelConfig,
  searchEnabled,
  searchKeys,
}: BuildChatToolsOptions): Promise<ChatToolsResult> {
  const resolvedSearchKeys = resolveSearchKeys(searchKeys);
  const canUseSearchTools =
    modelConfig.provider !== 'perplexity'
    && hasAnySearchKey(resolvedSearchKeys)
    && searchEnabled;
  const canCreateArtifacts =
    allowArtifactCreation && modelSupportsCustomTools(modelConfig);
  const tools: Record<string, any> = {};

  if (canUseSearchTools) {
    tools.webSearch = createWebSearchTool(resolvedSearchKeys);
    tools.browsePage = createBrowsePageTool(resolvedSearchKeys);
    tools.mapWebsite = createMapWebsiteTool(resolvedSearchKeys);
  }
  if (canCreateArtifacts) tools[ARTIFACT_TOOL_NAME] = createArtifactDocumentTool();
  await bindMcpTools(tools, connectorInstallationIds, modelConfig, allowStateChangingConnectorActions);

  return {
    tools,
    canUseTools: Object.keys(tools).length > 0,
    canUseSearchTools,
    canCreateArtifacts,
  };
}
