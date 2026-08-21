import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ConnectorMcpExecutionService,
  McpExecutionError,
  parseMcpToolCall,
} from './mcp-execution.ts';

const actorId = '01900000-0000-7000-8000-0000000096a1';
const installationId = '01900000-0000-7000-8000-0000000096a2';
const sessionId = '01900000-0000-7000-8000-0000000096a4';
const workspaceId = '01900000-0000-7000-8000-0000000096a5';
const schemaHash = 'a'.repeat(64);
const context = {
  actorId,
  email: 'tester@example.com',
  membershipRole: 'owner',
  sessionId,
  supabaseUserId: '01900000-0000-7000-8000-0000000096a6',
  workspaceId,
};

test('authorizes the exact schema before resolving credentials and executing', async () => {
  const order = [];
  let authorized;
  let transportInput;
  const service = new ConnectorMcpExecutionService(
    async () => context,
    {
      authorize: async (receivedContext, id, toolName, hash) => {
        order.push('authorize');
        authorized = { hash, id, toolName, workspaceId: receivedContext.workspaceId };
        return {
          inputSchema: {
            additionalProperties: false,
            properties: { query: { minLength: 1, type: 'string' } },
            required: ['query'],
            type: 'object',
          },
        };
      },
    },
    {
      resolve: async () => {
        order.push('resolve');
        return {
          accessToken: 'decrypted-access-token',
          allowLocalhost: false,
          endpointUrl: 'https://mcp.example/mcp',
          installationId,
        };
      },
    },
    async (input) => {
      order.push('execute');
      transportInput = input;
      return { content: [{ text: 'ok', type: 'text' }] };
    },
  );

  const receipt = await service.execute({
    arguments: { query: 'weather' },
    installationId,
    schemaHash,
    toolName: 'weather.lookup',
  });

  assert.deepEqual(order, ['authorize', 'resolve', 'execute']);
  assert.deepEqual(authorized, {
    hash: schemaHash,
    id: installationId,
    toolName: 'weather.lookup',
    workspaceId,
  });
  assert.equal(transportInput.accessToken, 'decrypted-access-token');
  assert.equal(receipt.schemaHash, schemaHash);
});

test('rejects non-allowlisted and schema-invalid calls before credential resolution', async () => {
  let resolutions = 0;
  const service = new ConnectorMcpExecutionService(
    async () => context,
    {
      authorize: async () => ({
        inputSchema: {
          additionalProperties: false,
          properties: { count: { minimum: 1, type: 'integer' } },
          required: ['count'],
          type: 'object',
        },
      }),
    },
    {
      resolve: async () => {
        resolutions += 1;
        throw new Error('must not resolve');
      },
    },
    async () => ({ mustNotExecute: true }),
  );

  await assert.rejects(
    service.execute({
      arguments: { count: 0, extra: true },
      installationId,
      schemaHash,
      toolName: 'safe_tool',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_SCHEMA_MISMATCH',
  );
  assert.equal(resolutions, 0);
});

test('validates bounded, schema-bound MCP tool calls', () => {
  const parsed = parseMcpToolCall({
    arguments: { location: 'Paris' },
    installationId,
    schemaHash,
    toolName: 'Weather.lookup-v2',
  });
  assert.equal(parsed.toolName, 'Weather.lookup-v2');

  for (const invalid of [
    { arguments: {}, installationId, schemaHash, toolName: 'unsafe tool' },
    { arguments: {}, installationId, schemaHash: 'bad', toolName: 'safe_tool' },
  ]) {
    assert.throws(
      () => parseMcpToolCall(invalid),
      (error) => error instanceof McpExecutionError
        && error.code === 'INVALID_MCP_TOOL_CALL',
    );
  }
  assert.throws(
    () => parseMcpToolCall({
      arguments: { payload: 'x'.repeat(70_000) },
      installationId,
      schemaHash,
      toolName: 'safe_tool',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_TOO_LARGE',
  );
});

test('compares JSON schema constants structurally, independent of key order', async () => {
  let executed = false;
  const service = new ConnectorMcpExecutionService(
    async () => context,
    {
      authorize: async () => ({
        inputSchema: {
          additionalProperties: false,
          properties: {
            filter: {
              additionalProperties: false,
              const: { first: 1, second: 2 },
              properties: {
                first: { type: 'integer' },
                second: { type: 'integer' },
              },
              type: 'object',
            },
          },
          required: ['filter'],
          type: 'object',
        },
      }),
    },
    {
      resolve: async () => ({
        accessToken: 'token',
        allowLocalhost: false,
        endpointUrl: 'https://mcp.example/mcp',
        installationId,
      }),
    },
    async () => {
      executed = true;
      return {};
    },
  );

  await service.execute({
    arguments: { filter: { second: 2, first: 1 } },
    installationId,
    schemaHash,
    toolName: 'files.read',
  });
  assert.equal(executed, true);
});
