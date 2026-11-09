import assert from 'node:assert/strict';
import test from 'node:test';

import { ConnectorToolService } from './tool-service.ts';

const installationId = '01900000-0000-7000-8000-0000000097a1';
const context = {
  actorId: '01900000-0000-7000-8000-0000000097a2',
  email: 'tester@example.com',
  membershipRole: 'owner',
  sessionId: '01900000-0000-7000-8000-0000000097a3',
  supabaseUserId: '01900000-0000-7000-8000-0000000097a4',
  workspaceId: '01900000-0000-7000-8000-0000000097a5',
};

test('normalizes, hashes, and atomically replaces discovered tools', async () => {
  let replaced;
  const service = new ConnectorToolService(
    async () => context,
    {
      resolve: async () => ({
        accessToken: 'server-only-token',
        allowLocalhost: false,
        endpointUrl: 'https://mcp.example/mcp',
        installationId,
      }),
    },
    {
      authorize: async () => { throw new Error('not used'); },
      list: async () => [],
      replace: async (_context, id, tools, discoveredAt) => {
        replaced = { discoveredAt, id, tools };
        return tools.map((tool) => ({
          annotations: tool.annotations,
          createdAt: discoveredAt,
          description: tool.description,
          discoveredAt,
          enabled: true,
          inputSchema: tool.input_schema,
          installationId: id,
          name: tool.name,
          outputSchema: tool.output_schema,
          schemaHash: tool.schema_hash,
          title: tool.title,
          updatedAt: discoveredAt,
          workspaceId: context.workspaceId,
        }));
      },
    },
    async (connection) => {
      assert.equal(connection.accessToken, 'server-only-token');
      return {
        serverVersion: '1.2.3',
        tools: [
          {
            annotations: { readOnlyHint: true, unknown: 'discard' },
            description: 'Lookup weather',
            inputSchema: {
              additionalProperties: true,
              properties: { city: { type: 'string' } },
              required: ['city'],
              type: 'object',
            },
            name: 'weather.lookup',
          },
        ],
      };
    },
  );

  const receipt = await service.sync(installationId);
  assert.equal(receipt.serverVersion, '1.2.3');
  assert.equal(replaced.id, installationId);
  assert.equal(replaced.tools[0].input_schema.additionalProperties, false);
  assert.deepEqual(replaced.tools[0].annotations, { readOnlyHint: true });
  assert.match(replaced.tools[0].schema_hash, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(replaced).includes('server-only-token'), false);
});

test('drops unsupported remote schemas without persisting or failing the sync', async () => {
  let replaced;
  const service = new ConnectorToolService(
    async () => context,
    {
      resolve: async () => ({
        accessToken: 'token',
        allowLocalhost: false,
        endpointUrl: 'https://mcp.example/mcp',
        installationId,
      }),
    },
    {
      authorize: async () => { throw new Error('not used'); },
      list: async () => [],
      replace: async (_context, id, tools) => {
        replaced = tools;
        return tools.map((tool) => ({ ...tool, name: tool.name }));
      },
    },
    async () => ({
      serverVersion: null,
      tools: [
        { inputSchema: { type: 'executable' }, name: 'unsafe' },
        { inputSchema: { properties: { city: { type: 'string' } }, type: 'object' }, name: 'safe' },
      ],
    }),
  );

  const receipt = await service.sync(installationId);
  assert.deepEqual(receipt.skipped, [{ code: 'INVALID_TOOL_SCHEMA', name: 'unsafe' }]);
  assert.deepEqual(replaced.map((tool) => tool.name), ['safe']);
});

test('fails the sync when no remote tool has a supported schema', async () => {
  let replacements = 0;
  const service = new ConnectorToolService(
    async () => context,
    {
      resolve: async () => ({
        accessToken: 'token',
        allowLocalhost: false,
        endpointUrl: 'https://mcp.example/mcp',
        installationId,
      }),
    },
    {
      authorize: async () => { throw new Error('not used'); },
      list: async () => [],
      replace: async () => { replacements += 1; return []; },
    },
    async () => ({
      serverVersion: null,
      tools: [{ inputSchema: { type: 'executable' }, name: 'unsafe' }],
    }),
  );

  await assert.rejects(service.sync(installationId), /invalid or unsupported/i);
  assert.equal(replacements, 0);
});
