import assert from 'node:assert/strict';
import test from 'node:test';

import {
  McpDiscoveryError,
  normalizeMcpToolName,
  normalizeMcpToolSchema,
  parseMcpDiscoveryPayload,
} from './mcp-discovery.ts';

test('normalizeMcpToolName preserves protocol-compatible case and punctuation', () => {
  assert.equal(normalizeMcpToolName('tavily-search'), 'tavily-search');
  assert.equal(normalizeMcpToolName(' Weather.lookup_v2 '), 'Weather.lookup_v2');
  assert.throws(
    () => normalizeMcpToolName('Tavily Search Tool!'),
    (err) => err instanceof McpDiscoveryError && err.code === 'INVALID_TOOL_NAME',
  );
});

test('normalizeMcpToolName rejects empty or excessive tool names', () => {
  assert.throws(
    () => normalizeMcpToolName(''),
    (err) => err instanceof McpDiscoveryError && err.code === 'INVALID_TOOL_NAME',
  );
  assert.throws(
    () => normalizeMcpToolName('a'.repeat(129)),
    (err) => err instanceof McpDiscoveryError && err.code === 'TOOL_NAME_TOO_LONG',
  );
});

test('normalizeMcpToolSchema normalizes JSON schema structures', () => {
  const schema = normalizeMcpToolSchema({
    properties: { query: { type: 'string' } },
    required: ['query'],
    type: 'object',
  });
  assert.equal(schema.type, 'object');
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, ['query']);
});

test('normalizeMcpToolSchema rejects unsupported remote references and unsafe structures', () => {
  assert.throws(
    () => normalizeMcpToolSchema({
      $ref: 'https://attacker.example/schema.json',
      additionalProperties: true,
      properties: { query: { type: 'string' } },
      type: 'object',
    }),
    (err) => err instanceof McpDiscoveryError && err.code === 'INVALID_TOOL_SCHEMA',
  );
  assert.throws(
    () => normalizeMcpToolSchema({
      properties: { query: { type: 'executable' } },
      type: 'object',
    }),
    (err) => err instanceof McpDiscoveryError && err.code === 'INVALID_TOOL_SCHEMA',
  );
});

test('parseMcpDiscoveryPayload parses valid tool payloads and rejects oversized lists', () => {
  const tools = parseMcpDiscoveryPayload({
    tools: [
      {
        description: 'Perform web search',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        name: 'web_search',
      },
    ],
  });
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'web_search');
  assert.equal(tools[0].description, 'Perform web search');
  assert.deepEqual(tools[0].annotations, {});

  const excessiveTools = Array.from({ length: 51 }, (_, i) => ({
    name: `tool_${i}`,
  }));
  assert.throws(
    () => parseMcpDiscoveryPayload({ tools: excessiveTools }),
    (err) => err instanceof McpDiscoveryError && err.code === 'EXCESSIVE_TOOLS_DISCOVERED',
  );
});
