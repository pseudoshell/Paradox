import 'server-only';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { requireServerActorContext } from '@/lib/auth/server';
import {
  assertBoundedJson,
  ConnectorMcpExecutionService,
  type ResolvedMcpConnection,
  type McpExecutionTransportInput,
} from './mcp-execution';
import { connectorMcpConnectionService } from './mcp-connection.server';
import { createPinnedMcpFetch } from './pinned-mcp-fetch.server';
import { connectorToolRepository } from './tool-repository.server';

const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_RESULT_BYTES = 1024 * 1024;
const CONNECT_TIMEOUT_MS = 10_000;
const TOOL_TIMEOUT_MS = 30_000;

export const connectorMcpExecutionService = new ConnectorMcpExecutionService(
  requireServerActorContext,
  connectorToolRepository,
  connectorMcpConnectionService,
  executeMcpTool,
);

export async function executeMcpTool(
  input: McpExecutionTransportInput,
): Promise<unknown> {
  return withMcpClient(input, async (client) => {
    const result = await client.callTool(
      { arguments: input.arguments, name: input.toolName },
      undefined,
      { maxTotalTimeout: TOOL_TIMEOUT_MS, timeout: TOOL_TIMEOUT_MS },
    );
    assertBoundedJson(result, MAX_RESULT_BYTES, 'MCP_RESULT_TOO_LARGE');
    return result;
  });
}

export async function listMcpTools(
  connection: ResolvedMcpConnection,
): Promise<{ serverVersion: string | null; tools: unknown[] }> {
  return withMcpClient(connection, async (client) => {
    const tools: unknown[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools(
        cursor ? { cursor } : undefined,
        { maxTotalTimeout: TOOL_TIMEOUT_MS, timeout: TOOL_TIMEOUT_MS },
      );
      tools.push(...page.tools);
      if (tools.length > 50) {
        throw new Error('MCP_TOOL_LIMIT_EXCEEDED');
      }
      cursor = page.nextCursor;
    } while (cursor);
    return {
      serverVersion: client.getServerVersion()?.version ?? null,
      tools,
    };
  });
}

export async function pingMcpServer(
  connection: ResolvedMcpConnection,
): Promise<void> {
  await withMcpClient(connection, async (client) => {
    await client.ping({
      maxTotalTimeout: CONNECT_TIMEOUT_MS,
      timeout: CONNECT_TIMEOUT_MS,
    });
  });
}

async function withMcpClient<Result>(
  connection: ResolvedMcpConnection,
  operation: (client: Client) => Promise<Result>,
): Promise<Result> {
  const transport = new StreamableHTTPClientTransport(new URL(connection.endpointUrl), {
    fetch: createPinnedMcpFetch(connection.endpointUrl, {
      accessToken: connection.accessToken,
      allowLocalhost: connection.allowLocalhost,
      maxRequestBytes: MAX_REQUEST_BYTES,
      maxResponseBytes: MAX_RESULT_BYTES,
      timeoutMs: TOOL_TIMEOUT_MS,
    }),
    reconnectionOptions: {
      initialReconnectionDelay: 250,
      maxReconnectionDelay: 1_000,
      reconnectionDelayGrowFactor: 2,
      maxRetries: 1,
    },
  });
  const client = new Client(
    { name: 'paradox', version: '1.0.0' },
    { capabilities: {}, enforceStrictCapabilities: true },
  );
  try {
    await client.connect(transport, {
      maxTotalTimeout: CONNECT_TIMEOUT_MS,
      timeout: CONNECT_TIMEOUT_MS,
    });
    return await operation(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}
