import assert from 'node:assert/strict';
import test from 'node:test';

import {
  McpDiscoveryError,
  normalizeMcpToolSchema,
  resolveJsonPointer,
} from './mcp-discovery.ts';
import {
  ConnectorMcpExecutionService,
  McpExecutionError,
} from './mcp-execution.ts';

const actorId = '01900000-0000-7000-8000-0000000096a1';
const installationId = '01900000-0000-7000-8000-0000000096a2';
const sessionId = '01900000-0000-7000-8000-0000000096a4';
const workspaceId = '01900000-0000-7000-8000-0000000096a5';
const schemaHash = 'b'.repeat(64);
const context = {
  actorId,
  email: 'tester@example.com',
  membershipRole: 'owner',
  sessionId,
  supabaseUserId: '01900000-0000-7000-8000-0000000096a6',
  workspaceId,
};

function createMockExecutionService(inputSchema) {
  let executedArgs = null;
  const service = new ConnectorMcpExecutionService(
    async () => context,
    {
      authorize: async () => ({ inputSchema }),
    },
    {
      resolve: async () => ({
        accessToken: 'test-token',
        allowLocalhost: false,
        endpointUrl: 'https://mcp.example/mcp',
        installationId,
      }),
    },
    async (input) => {
      executedArgs = input.arguments;
      return { content: [{ text: 'success', type: 'text' }] };
    },
  );
  return {
    getExecutedArgs: () => executedArgs,
    service,
  };
}

test('resolveJsonPointer resolves valid JSON pointers and handles escaped tokens', () => {
  const root = {
    $defs: {
      Filter: { type: 'string' },
      'user/name': { type: 'string' },
    },
    nested: {
      list: [{ item: 'first' }, { item: 'second' }],
    },
  };

  assert.deepEqual(resolveJsonPointer(root, '#/$defs/Filter'), { type: 'string' });
  assert.deepEqual(resolveJsonPointer(root, '#/$defs/user~1name'), { type: 'string' });
  assert.deepEqual(resolveJsonPointer(root, '#/nested/list/1'), { item: 'second' });
  assert.equal(resolveJsonPointer(root, '#/$defs/NonExistent'), undefined);
  assert.equal(resolveJsonPointer(root, 'https://external.example'), undefined);
});

test('normalizeMcpToolSchema inlines local $defs and definitions references safely', () => {
  const rawSchema = {
    $defs: {
      UserData: {
        properties: {
          age: { type: 'integer' },
          name: { type: 'string' },
        },
        required: ['name'],
        type: 'object',
      },
    },
    properties: {
      user: {
        $ref: '#/$defs/UserData',
        description: 'Target user record',
      },
    },
    required: ['user'],
    type: 'object',
  };

  const normalized = normalizeMcpToolSchema(rawSchema);

  assert.equal(normalized.type, 'object');
  assert.equal(normalized.additionalProperties, false);
  assert.deepEqual(normalized.required, ['user']);
  assert.equal(normalized.properties.user.type, 'object');
  assert.equal(normalized.properties.user.description, 'Target user record');
  assert.deepEqual(normalized.properties.user.required, ['name']);
  assert.equal(normalized.properties.user.properties.name.type, 'string');
  assert.equal(normalized.properties.user.properties.age.type, 'integer');
});

test('normalizeMcpToolSchema handles cyclic references without infinite recursion', () => {
  const cyclicSchema = {
    $defs: {
      Node: {
        properties: {
          child: { $ref: '#/$defs/Node' },
          id: { type: 'string' },
        },
        type: 'object',
      },
    },
    properties: {
      rootNode: { $ref: '#/$defs/Node' },
    },
    type: 'object',
  };

  const normalized = normalizeMcpToolSchema(cyclicSchema);
  assert.equal(normalized.type, 'object');
  assert.equal(normalized.properties.rootNode.type, 'object');
  assert.equal(normalized.properties.rootNode.properties.id.type, 'string');
  assert.equal(normalized.properties.rootNode.properties.child.type, 'object');
});

test('normalizeMcpToolSchema preserves child object additionalProperties maps and schemas', () => {
  const schema = normalizeMcpToolSchema({
    properties: {
      freeform: {
        type: 'object',
      },
      headers: {
        additionalProperties: true,
        type: 'object',
      },
      tags: {
        additionalProperties: { type: 'string' },
        type: 'object',
      },
    },
    type: 'object',
  });

  // Root tool arguments object is closed by default
  assert.equal(schema.additionalProperties, false);

  // Child map object preserves schema
  assert.deepEqual(schema.properties.tags.additionalProperties, { type: 'string' });

  // Child open object preserves boolean true
  assert.equal(schema.properties.headers.additionalProperties, true);

  // Child free-form object leaves additionalProperties unconstrained (not forced to false)
  assert.equal(schema.properties.freeform.additionalProperties, undefined);
});

test('execution service validates dictionary / map arguments with typed values', async () => {
  const inputSchema = normalizeMcpToolSchema({
    properties: {
      labels: {
        additionalProperties: { type: 'string' },
        type: 'object',
      },
    },
    required: ['labels'],
    type: 'object',
  });

  const { service, getExecutedArgs } = createMockExecutionService(inputSchema);

  // Valid map of string -> string
  await service.execute({
    arguments: { labels: { env: 'production', tier: 'frontend' } },
    installationId,
    schemaHash,
    toolName: 'tagger',
  });
  assert.deepEqual(getExecutedArgs(), {
    labels: { env: 'production', tier: 'frontend' },
  });

  // Invalid map containing a non-string value (e.g. number)
  await assert.rejects(
    service.execute({
      arguments: { labels: { env: 'production', port: 8080 } },
      installationId,
      schemaHash,
      toolName: 'tagger',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_SCHEMA_MISMATCH',
  );
});

test('execution service validates free-form objects and rejects unknown root arguments', async () => {
  const inputSchema = normalizeMcpToolSchema({
    properties: {
      metadata: {
        additionalProperties: true,
        type: 'object',
      },
    },
    required: ['metadata'],
    type: 'object',
  });

  const { service, getExecutedArgs } = createMockExecutionService(inputSchema);

  // Free-form metadata allows arbitrary JSON structures
  await service.execute({
    arguments: { metadata: { nested: { count: 42, tags: ['a', 'b'] } } },
    installationId,
    schemaHash,
    toolName: 'recorder',
  });
  assert.deepEqual(getExecutedArgs(), {
    metadata: { nested: { count: 42, tags: ['a', 'b'] } },
  });

  // Unknown root arguments are rejected because root tool schema is closed
  await assert.rejects(
    service.execute({
      arguments: { metadata: { key: 'val' }, unauthorizedArg: 'bad' },
      installationId,
      schemaHash,
      toolName: 'recorder',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_SCHEMA_MISMATCH',
  );
});

test('execution service respects nullable and optional fields strictly', async () => {
  const inputSchema = normalizeMcpToolSchema({
    properties: {
      nullableField: {
        nullable: true,
        type: 'string',
      },
      optionalString: {
        type: 'string',
      },
    },
    type: 'object',
  });

  const { service, getExecutedArgs } = createMockExecutionService(inputSchema);

  // Omitted optional string is valid
  await service.execute({
    arguments: {},
    installationId,
    schemaHash,
    toolName: 'checker',
  });
  assert.deepEqual(getExecutedArgs(), {});

  // Null on nullableField is valid
  await service.execute({
    arguments: { nullableField: null },
    installationId,
    schemaHash,
    toolName: 'checker',
  });
  assert.deepEqual(getExecutedArgs(), { nullableField: null });

  // Null on optionalString (not declared nullable) is rejected
  await assert.rejects(
    service.execute({
      arguments: { optionalString: null },
      installationId,
      schemaHash,
      toolName: 'checker',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_SCHEMA_MISMATCH',
  );
});

test('execution service blocks prototype pollution attempts in arguments', async () => {
  const inputSchema = normalizeMcpToolSchema({
    properties: {
      data: {
        type: 'object',
      },
    },
    type: 'object',
  });

  const { service } = createMockExecutionService(inputSchema);

  await assert.rejects(
    service.execute({
      arguments: { data: JSON.parse('{"__proto__": {"polluted": true}}') },
      installationId,
      schemaHash,
      toolName: 'checker',
    }),
    (error) => error instanceof McpExecutionError
      && error.code === 'MCP_ARGUMENTS_SCHEMA_MISMATCH',
  );
});
