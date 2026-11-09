import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

import { McpDiscoveryError, normalizeMcpToolSchema, resolveJsonPointer } from './mcp-discovery.ts';
import { ConnectorMcpExecutionService, McpExecutionError } from './mcp-execution.ts';
import { compileBoundedSchemaPattern } from './mcp-schema-pattern.ts';

const request = {
  installationId: '01900000-0000-7000-8000-0000000096a2',
  schemaHash: 'b'.repeat(64),
  toolName: 'checker',
};

function fixture(rawSchema, { persisted = false } = {}) {
  const inputSchema = persisted ? rawSchema : normalizeMcpToolSchema(rawSchema);
  const calls = [];
  const service = new ConnectorMcpExecutionService(
    async () => ({}),
    { authorize: async () => ({ inputSchema }) },
    { resolve: async () => { calls.push('resolve'); return {}; } },
    async () => { calls.push('execute'); return {}; },
  );
  return {
    calls,
    inputSchema,
    execute: (arguments_) => service.execute({ ...request, arguments: arguments_ }),
  };
}

async function rejectsArguments(subject, args, code = 'MCP_ARGUMENTS_SCHEMA_MISMATCH') {
  subject.calls.length = 0;
  await assert.rejects(subject.execute(args), (error) =>
    error instanceof McpExecutionError && error.code === code);
  assert.deepEqual(subject.calls, []);
}

test('boolean property schemas preserve allow-any and reject-all semantics', async () => {
  const subject = fixture({ properties: { anything: true, blocked: false }, type: 'object' });
  assert.equal(subject.inputSchema.properties.anything, true);
  assert.equal(subject.inputSchema.properties.blocked, false);
  for (const anything of [null, 7, 'text', [], { nested: true }]) {
    await subject.execute({ anything });
  }
  for (const blocked of [null, 7, {}, []]) await rejectsArguments(subject, { blocked });
});

test('boolean root schemas and boolean composition branches remain constraints', async () => {
  await fixture(true).execute({ unconstrained: [1, null] });
  await rejectsArguments(fixture(false), {});
  for (const schema of [{ allOf: [false] }, { anyOf: [false] }, { oneOf: [true, true] }]) {
    await rejectsArguments(fixture(schema), {});
  }
  await fixture({ anyOf: [false, { properties: { x: true }, required: ['x'] }] }).execute({ x: 1 });
});

test('required fields absent from properties are retained and validated at every depth', async () => {
  const subject = fixture({
    properties: { optional: { type: 'string' }, nested: { type: 'object', required: ['id'] } },
    required: ['mustExist'],
    type: 'object',
  });
  assert.deepEqual(subject.inputSchema.required, ['mustExist']);
  await rejectsArguments(subject, {});
  await rejectsArguments(subject, { mustExist: true, nested: {} });
  await subject.execute({ mustExist: 3, nested: { id: 'present' } });
  await rejectsArguments(subject, { mustExist: true, unknown: true });
});

test('root allOf validates branch properties without admitting unknown arguments', async () => {
  const subject = fixture({
    type: 'object',
    allOf: [
      { properties: { x: { type: 'string' } }, required: ['x'] },
      { properties: { y: { type: 'integer' } }, required: ['y'] },
    ],
  });
  await subject.execute({ x: 'valid', y: 1 });
  await rejectsArguments(subject, { x: 2, y: 1 });
  await rejectsArguments(subject, { x: 'valid', y: 1, z: true });
  await rejectsArguments(subject, { x: 'valid' });
});

for (const keyword of ['anyOf', 'oneOf']) {
  test(`root ${keyword} preserves alternative fields and branch constraints`, async () => {
    const subject = fixture({
      [keyword]: [
        { properties: { x: { type: 'string' } }, required: ['x'], additionalProperties: false },
        { properties: { y: { type: 'integer' } }, required: ['y'], additionalProperties: false },
      ],
    });
    await subject.execute({ x: 'valid' });
    await subject.execute({ y: 7 });
    await rejectsArguments(subject, { x: 1 });
    await rejectsArguments(subject, { y: 'invalid' });
    await rejectsArguments(subject, { x: 'valid', extra: 7 });
  });
}

test('explicit additionalProperties false retains its own lexical scope in allOf', async () => {
  await rejectsArguments(fixture({
    additionalProperties: false,
    allOf: [{ properties: { x: { type: 'string' } }, required: ['x'] }],
  }), { x: 'valid' });
});

test('modern ref siblings intersect constraints rather than replacing the target', async () => {
  const subject = fixture({
    $defs: { Positive: { type: 'number', minimum: 10 } },
    properties: { n: { $ref: '#/$defs/Positive', minimum: 0, maximum: 20 } },
  });
  await subject.execute({ n: 15 });
  await rejectsArguments(subject, { n: 5 });
  await rejectsArguments(subject, { n: 25 });
  const conflicting = fixture({
    $defs: { Text: { type: 'string' } },
    properties: { n: { $ref: '#/$defs/Text', type: 'number' } },
  });
  await rejectsArguments(conflicting, { n: 1 });
  await rejectsArguments(conflicting, { n: 'one' });
});

test('persisted local refs enforce their modern sibling constraints', async () => {
  const subject = fixture({
    $defs: { Positive: { type: 'number', minimum: 10 } },
    properties: { n: { $ref: '#/$defs/Positive', maximum: 20 } },
    type: 'object',
  }, { persisted: true });
  await subject.execute({ n: 15 });
  await rejectsArguments(subject, { n: 5 });
  await rejectsArguments(subject, { n: 25 });
});

test('draft-07 ref siblings use the declared dialect instead of modern intersection', async () => {
  const raw = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    definitions: { Positive: { type: 'number', minimum: 10 } },
    properties: { n: { $ref: '#/definitions/Positive', maximum: 5 } },
    type: 'object',
  };
  for (const persisted of [false, true]) {
    const subject = fixture(raw, { persisted });
    await subject.execute({ n: 15 });
    await rejectsArguments(subject, { n: 5 });
  }
});

test('recursive references validate descendants and independent sibling aliases', async () => {
  const subject = fixture({
    $defs: {
      Node: {
        type: 'object',
        properties: { id: { type: 'string' }, child: { $ref: '#/$defs/Alias' } },
        required: ['id'],
        additionalProperties: false,
      },
      Alias: { $ref: '#/$defs/Node' },
    },
    properties: { first: { $ref: '#/$defs/Node' }, second: { $ref: '#/$defs/Alias' } },
  });
  await subject.execute({ first: { id: 'a', child: { id: 'b', child: { id: 'c' } } }, second: { id: 'd' } });
  await rejectsArguments(subject, { first: { id: 'a', child: { id: 123 } } });
  await rejectsArguments(subject, { first: { id: 'a', child: {} } });
  await rejectsArguments(subject, { second: {} });
  await rejectsArguments(subject, { first: { id: 'a', child: { id: 'b', extra: 1 } } });
});

test('root self references validate descendants rather than accepting repeated ref strings', async () => {
  const subject = fixture({
    type: 'object',
    properties: { id: { type: 'string' }, child: { $ref: '#' } },
    required: ['id'],
  });
  await subject.execute({ id: 'a', child: { id: 'b', child: { id: 'c' } } });
  await rejectsArguments(subject, { id: 'a', child: { id: 'b', child: { id: 2 } } });
});

test('non-progressing reference cycles fail explicitly before connection resolution', async () => {
  const subject = fixture({
    $defs: { A: { $ref: '#/$defs/B' }, B: { $ref: '#/$defs/A' } },
    properties: { value: { $ref: '#/$defs/A' } },
  });
  await rejectsArguments(subject, { value: {} }, 'MCP_UNSUPPORTED_TOOL_SCHEMA');
});

test('tuple additionalItems false and typed additionalItems remain enforced', async () => {
  const closed = fixture({ properties: { tuple: { type: 'array', items: [{ type: 'string' }], additionalItems: false } } });
  await closed.execute({ tuple: ['a'] });
  await rejectsArguments(closed, { tuple: ['a', 1] });
  const typed = fixture({ properties: { tuple: { type: 'array', items: [true, false], additionalItems: { type: 'integer' } } } });
  await typed.execute({ tuple: [7] });
  await rejectsArguments(typed, { tuple: [7, null] });
  const tail = fixture({ properties: { tuple: { type: 'array', items: [{ type: 'string' }], additionalItems: { type: 'integer' } } } });
  await tail.execute({ tuple: ['a', 1, 2] });
  await rejectsArguments(tail, { tuple: ['a', 1, 'bad'] });
});

test('boolean homogeneous items and boolean ref targets do not become object schemas', async () => {
  const subject = fixture({
    $defs: { Any: true, Never: false },
    properties: { list: { type: 'array', items: false }, any: { $ref: '#/$defs/Any' }, never: { $ref: '#/$defs/Never' } },
  });
  await subject.execute({ list: [], any: 7 });
  await rejectsArguments(subject, { list: [1] });
  await rejectsArguments(subject, { never: {} });
});

test('safe fixed-width patterns retain JSON Schema search and anchor semantics', async () => {
  const subject = fixture({ properties: { value: { type: 'string', pattern: '^[A-Z][0-9]$' } } });
  await subject.execute({ value: 'A7' });
  await rejectsArguments(subject, { value: 'A77' });
  await rejectsArguments(subject, { value: 'a7' });
  await fixture({ properties: { value: { pattern: '[A-Z][0-9]' } } }).execute({ value: 'prefix A7 suffix' });
});

test('bounded non-backtracking patterns support common repetitions and UUID constraints', async () => {
  const subject = fixture({ properties: { value: { pattern: '^[a-z]+$' } } });
  await subject.execute({ value: 'letters' });
  await rejectsArguments(subject, { value: '' });
  await rejectsArguments(subject, { value: 'letters1' });
  const uuid = fixture({ properties: { id: { pattern: '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' } } });
  await uuid.execute({ id: request.installationId });
  await rejectsArguments(uuid, { id: `${request.installationId}z` });
  await rejectsArguments(uuid, { id: 'invalid' });
  const overlapping = fixture({ properties: { value: { pattern: '^a*a*a*b$' } } });
  await overlapping.execute({ value: `${'a'.repeat(30_000)}b` });
  await rejectsArguments(overlapping, { value: `${'a'.repeat(30_000)}!` });
});

test('supported pattern subset agrees with native semantics on bounded inputs', () => {
  const patterns = ['', '^$', '^a+$', 'a*ab', 'a?a', 'a{0,3}b', 'a{2,}b', '[a-b]+',
    '^\\d{2}-\\w?$', '[^a]+$', '.+', '^a$', '^a\\r?\\n$', 'a$b', '^a^', '\\[a\\]', '[\\]a]', 'a{0}'];
  const values = ['', 'a', 'b', 'aaa', 'ab', 'aaab', 'aaaab', '12-a', '12-', '[a]',
    'a\n', 'a\r', 'a\r\n', 'a\u2028', 'a\u2029', '\n', '\r\n', '😀', ']'];
  for (const pattern of patterns) {
    const bounded = compileBoundedSchemaPattern(pattern);
    const native = new RegExp(pattern);
    for (const value of values) assert.equal(bounded.test(value), native.test(value), JSON.stringify({ pattern, value }));
  }
});

test('aggregate pattern matching work fails explicitly instead of monopolizing execution', async () => {
  const subject = fixture({ properties: { value: { pattern: `${'a?'.repeat(100)}b$` } } });
  await rejectsArguments(subject, { value: 'a'.repeat(30_000) }, 'MCP_SCHEMA_VALIDATION_TOO_COMPLEX');
});

test('untrusted exponential regex is rejected in a bounded subprocess using real modules', () => {
  const moduleUrl = new URL('./mcp-execution.ts', import.meta.url).href;
  const script = `
    import { ConnectorMcpExecutionService } from ${JSON.stringify(moduleUrl)};
    const service = new ConnectorMcpExecutionService(async () => ({}), {
      authorize: async () => ({ inputSchema: { properties: { value: { type: 'string', pattern: '^(a+)+$' } } } }),
    }, { resolve: async () => { throw new Error('must not resolve'); } }, async () => { throw new Error('must not execute'); });
    try { await service.execute({ ...${JSON.stringify(request)}, arguments: { value: 'a'.repeat(40) + '!' } }); process.exit(2); }
    catch (error) { if (error.code !== 'MCP_UNSUPPORTED_TOOL_SCHEMA') throw error; }
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 3_000 });
  assert.equal(child.error, undefined);
  assert.equal(child.status, 0, child.stderr);
});

test('patterns the bounded matcher cannot run are dropped in discovery and refused in persisted execution', async () => {
  for (const pattern of ['^(a+)+$', '[', '(?=a)a', '(a)\\1', 'a|b', 'a{999999}', 'a{3,2}']) {
    const raw = { properties: { value: { type: 'string', pattern } } };
    const normalized = normalizeMcpToolSchema(raw);
    assert.equal(JSON.stringify(normalized).includes('pattern'), false);
    await rejectsArguments(fixture(raw, { persisted: true }), { value: 'a' }, 'MCP_UNSUPPORTED_TOOL_SCHEMA');
  }
  assert.throws(() => normalizeMcpToolSchema({ properties: { value: { pattern: 5 } } }), (error) =>
    error instanceof McpDiscoveryError && error.code === 'INVALID_TOOL_SCHEMA');
});

test('remote and unresolved refs and unsupported validation keywords fail closed', async () => {
  for (const property of [
    { $ref: 'https://attacker.example/schema' }, { $ref: '#/$defs/missing' },
    { type: 'array', uniqueItems: true }, { type: 'number', multipleOf: 2 },
    { not: { type: 'string' } }, { minLength: '1' }, { type: 'invalid' }, { enum: 'bad' },
  ]) {
    const raw = { properties: { value: property } };
    assert.throws(() => normalizeMcpToolSchema(raw), McpDiscoveryError);
    await rejectsArguments(fixture(raw, { persisted: true }), { value: 3 }, 'MCP_UNSUPPORTED_TOOL_SCHEMA');
  }
});

test('root references preserve definitions and validate recursive descendants', async () => {
  for (const dialect of [undefined, 'http://json-schema.org/draft-07/schema#']) {
    const subject = fixture({
      ...(dialect ? { $schema: dialect } : {}),
      $ref: '#/$defs/Node',
      $defs: { Node: { type: 'object', properties: { id: { type: 'string' }, child: { $ref: '#/$defs/Node' } }, required: ['id'] } },
    });
    await subject.execute({ id: 'a', child: { id: 'b' } });
    await rejectsArguments(subject, { id: 'a', child: { id: 2 } });
  }
});

test('literal ref-looking data is not interpreted as a schema reference', async () => {
  const subject = fixture({ properties: { value: { const: { $ref: 'literal data' } } } });
  await subject.execute({ value: { $ref: 'literal data' } });
  await rejectsArguments(subject, { value: { $ref: 'different data' } });
});

test('unsupported dialect changes and 2020-12 legacy tuple forms fail explicitly', () => {
  for (const schema of [
    { $schema: 'https://example.com/unknown-schema' },
    { $schema: 'https://json-schema.org/draft/2020-12/schema', items: [true] },
    { $schema: 'https://json-schema.org/draft/2020-12/schema', additionalItems: false },
  ]) assert.throws(() => normalizeMcpToolSchema(schema), McpDiscoveryError);
});

test('explicit closed schemas do not admit a required field absent from properties', async () => {
  const subject = fixture({ type: 'object', required: ['token'], additionalProperties: false });
  await rejectsArguments(subject, {});
  await rejectsArguments(subject, { token: 'present' });
});

test('root closure retains typed additional-property constraints on required and composed fields', async () => {
  const required = fixture({ required: ['token'], additionalProperties: { type: 'string' } });
  await required.execute({ token: 'present' });
  await rejectsArguments(required, { token: 7 });
  const composed = fixture({
    additionalProperties: { type: 'string' },
    allOf: [{ properties: { value: { minLength: 1 } }, required: ['value'] }],
  });
  await composed.execute({ value: 'present' });
  await rejectsArguments(composed, { value: 7 });
  const reference = fixture({
    $ref: '#/$defs/Closed',
    $defs: { Closed: { type: 'object', required: ['token'], additionalProperties: false } },
  });
  await rejectsArguments(reference, {});
  await rejectsArguments(reference, { token: 'present' });
});

test('non-JSON objects and sparse arrays fail before connector resolution', async () => {
  const subject = fixture(true);
  await rejectsArguments(subject, { value: new Date() }, 'INVALID_MCP_TOOL_CALL');
  await rejectsArguments(subject, { value: new Array(2) }, 'INVALID_MCP_TOOL_CALL');
});

test('JSON pointers reject ambiguous array indexes and malformed escaping', () => {
  const root = { items: [true, false] };
  for (const ref of ['#/items/1extra', '#/items/01', '#/items/-1', '#/items/0~2']) {
    assert.equal(resolveJsonPointer(root, ref), undefined);
  }
  assert.equal(resolveJsonPointer(root, '#'), root);
});

test('schema literals, recursion depth, and reference expansion stay bounded', () => {
  let literal = 1;
  for (let index = 0; index < 30; index += 1) literal = { nested: literal };
  assert.throws(() => normalizeMcpToolSchema({ properties: { value: { const: literal } } }), McpDiscoveryError);
  const cyclic = {};
  cyclic.properties = { value: cyclic };
  assert.throws(() => normalizeMcpToolSchema(cyclic), McpDiscoveryError);
  const defs = { Leaf: { type: 'string' } };
  for (let index = 0; index < 5; index += 1) {
    defs[`Layer${index}`] = { allOf: Array.from({ length: 10 }, () => ({ $ref: `#/$defs/${index ? `Layer${index - 1}` : 'Leaf'}` })) };
  }
  assert.throws(() => normalizeMcpToolSchema({ $defs: defs, properties: { value: { $ref: '#/$defs/Layer4' } } }), McpDiscoveryError);
});

test('string lengths count Unicode code points and safe names apply inside free-form JSON', async () => {
  const subject = fixture({ properties: { value: { type: 'string', minLength: 1, maxLength: 1 }, metadata: true } });
  await subject.execute({ value: '😀' });
  await rejectsArguments(subject, { value: '😀😀' });
  await rejectsArguments(subject, { metadata: { nested: JSON.parse('{"__proto__": {"polluted": true}}') } });
});
