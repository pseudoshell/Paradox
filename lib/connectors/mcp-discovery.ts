import { validateMcpEndpointUrl } from './egress-policy.ts';
import { compileBoundedSchemaPattern } from './mcp-schema-pattern.ts';

const MAX_SCHEMA_BYTES = 32 * 1024;
const MAX_SCHEMA_DEPTH = 16;
const MAX_SCHEMA_NODES = 1_500;
const MAX_TOOLS = 50;
const SCALAR_TYPES = new Set([
  'array', 'boolean', 'integer', 'null', 'number', 'object', 'string',
]);

export class McpDiscoveryError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'McpDiscoveryError';
    this.code = code;
  }
}

export interface DiscoveredMcpTool {
  annotations: Record<string, boolean>;
  description: string;
  inputSchema: Record<string, unknown>;
  name: string;
  outputSchema: Record<string, unknown> | null;
  title: string | null;
}

export interface McpDiscoveryResult {
  capabilities: string[];
  endpointUrl: string;
  serverVersion: string | null;
  tools: DiscoveredMcpTool[];
}

export interface SkippedMcpTool {
  code: string;
  name: string;
}

export interface ParsedMcpDiscovery {
  skipped: SkippedMcpTool[];
  tools: DiscoveredMcpTool[];
}

const SKIPPABLE_TOOL_FAILURES = new Set([
  'INVALID_TOOL_NAME',
  'INVALID_TOOL_SCHEMA',
  'MALFORMED_TOOL_ENTRY',
  'TOOL_NAME_TOO_LONG',
  'TOOL_SCHEMA_TOO_LARGE',
]);

export interface DiscoverMcpOptions {
  allowLocalhost?: boolean;
}

export function normalizeMcpToolName(rawName: string): string {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || !/^[A-Za-z0-9_.-]+$/.test(name)) {
    throw new McpDiscoveryError(
      'INVALID_TOOL_NAME',
      'MCP tool names must use protocol-compatible characters.',
    );
  }
  if (name.length > 128) {
    throw new McpDiscoveryError(
      'TOOL_NAME_TOO_LONG',
      'MCP tool names cannot exceed 128 characters.',
    );
  }
  return name;
}

interface NormalizationState {
  nodes: number;
  rootRaw: unknown;
  visitedRefs: Set<string>;
  ignoreRefSiblings: boolean;
}

export function resolveJsonPointer(root: unknown, pointer: string): unknown {
  if (pointer === '#') return root;
  if (typeof pointer !== 'string' || !pointer.startsWith('#/')) return undefined;
  if (/~(?:[^01]|$)/.test(pointer)) return undefined;
  const parts = pointer.slice(2).split('/').map((part) =>
    part.replace(/~1/g, '/').replace(/~0/g, '~')
  );
  let current: unknown = root;
  for (const part of parts) {
    if (!current || typeof current !== 'object') return undefined;
    if (Array.isArray(current)) {
      if (!/^(0|[1-9][0-9]*)$/.test(part)) return undefined;
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else {
      if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
      current = (current as Record<string, unknown>)[part];
    }
  }
  return current;
}

export function normalizeMcpToolSchema(
  rawSchema: unknown,
): Record<string, unknown> {
  assertRawSchemaBounds(rawSchema);
  const dialect = isPlainObject(rawSchema) ? rawSchema.$schema : undefined;
  if (dialect !== undefined && ![
    'http://json-schema.org/draft-07/schema#',
    'https://json-schema.org/draft/2019-09/schema',
    'https://json-schema.org/draft/2020-12/schema',
  ].includes(dialect as string)) throw invalidSchema();
  const state: NormalizationState = {
    nodes: 0,
    rootRaw: rawSchema,
    visitedRefs: new Set<string>(),
    ignoreRefSiblings: dialect === 'http://json-schema.org/draft-07/schema#',
  };
  const node = normalizeSchemaNode(rawSchema, 0, state);
  const normalized: Record<string, unknown> = typeof node === 'boolean'
    ? { allOf: [node], type: 'object' }
    : node;
  if (isPlainObject(rawSchema) && rawSchema.$ref !== undefined) {
    if (typeof rawSchema.$schema === 'string') normalized.$schema = rawSchema.$schema;
    for (const key of ['$defs', 'definitions']) {
      const definitions = rawSchema[key];
      if (definitions === undefined) continue;
      if (!isPlainObject(definitions)) throw invalidSchema();
      normalized[key] = Object.fromEntries(Object.entries(definitions).map(([name, entry]) => {
        if (!isSafePropertyName(name)) throw invalidSchema();
        return [name, normalizeSchemaNode(entry, 1, state, false)];
      }));
    }
  }
  if (normalized.type === undefined) normalized.type = 'object';
  if (typeof rawSchema === 'boolean') {
    normalized.additionalProperties = true;
  } else if ((!isPlainObject(rawSchema) || rawSchema.additionalProperties !== false)
    && normalized.additionalProperties !== false) {
    const properties = isPlainObject(normalized.properties) ? normalized.properties : {};
    const additionalSchema = isPlainObject(normalized.additionalProperties)
      ? normalized.additionalProperties
      : true;
    for (const name of Array.from(collectRootPropertyNames(normalized, normalized))) {
      if (!Object.prototype.hasOwnProperty.call(properties, name)) properties[name] = additionalSchema;
    }
    normalized.properties = properties;
    normalized.additionalProperties = false;
  }
  assertNormalizedRefs(normalized, normalized);

  assertBoundedSchema(normalized);
  return normalized;
}

export function parseMcpDiscoveryPayload(raw: unknown): DiscoveredMcpTool[] {
  return parseDiscoveryPayload(raw, false).tools;
}

/**
 * Vendor tool lists mix tools we can bound with tools whose schemas use keywords the
 * validator cannot enforce. One such tool must not cost the caller the whole server,
 * so unsupported tools are dropped and reported instead of failing the discovery.
 */
export function parseMcpDiscoveryPayloadResilient(raw: unknown): ParsedMcpDiscovery {
  return parseDiscoveryPayload(raw, true);
}

function parseDiscoveryPayload(
  raw: unknown,
  skipUnsupported: boolean,
): ParsedMcpDiscovery {
  if (!isPlainObject(raw)) {
    throw new McpDiscoveryError(
      'INVALID_DISCOVERY_PAYLOAD',
      'The MCP discovery response must be an object.',
    );
  }
  const rawTools = Array.isArray(raw.tools)
    ? raw.tools
    : Array.isArray(raw.items)
      ? raw.items
      : null;
  if (!rawTools) {
    throw new McpDiscoveryError(
      'INVALID_DISCOVERY_PAYLOAD',
      'The MCP discovery response does not contain a tool list.',
    );
  }
  if (rawTools.length > MAX_TOOLS) {
    throw new McpDiscoveryError(
      'EXCESSIVE_TOOLS_DISCOVERED',
      `MCP discovery cannot persist more than ${MAX_TOOLS} tools.`,
    );
  }

  const tools: DiscoveredMcpTool[] = [];
  const skipped: SkippedMcpTool[] = [];
  let firstFailure: unknown = null;
  for (const rawTool of rawTools) {
    try {
      tools.push(parseTool(rawTool));
    } catch (error) {
      if (
        !skipUnsupported
        || !(error instanceof McpDiscoveryError)
        || !SKIPPABLE_TOOL_FAILURES.has(error.code)
      ) throw error;
      firstFailure ??= error;
      skipped.push({
        code: error.code,
        name: isPlainObject(rawTool) && typeof rawTool.name === 'string'
          ? rawTool.name.slice(0, 64)
          : 'unknown',
      });
    }
  }
  if (tools.length === 0 && firstFailure) throw firstFailure;

  const names = new Set<string>();
  for (const tool of tools) {
    if (names.has(tool.name)) {
      throw new McpDiscoveryError(
        'DUPLICATE_TOOL_NAME',
        'The MCP server returned duplicate tool names.',
      );
    }
    names.add(tool.name);
  }
  return {
    skipped,
    tools: tools.sort((left, right) => left.name.localeCompare(right.name, 'en')),
  };
}

export async function discoverMcpTools(
  endpointUrl: string,
  rawPayload: unknown,
  options: DiscoverMcpOptions = {},
): Promise<McpDiscoveryResult> {
  const validatedUrl = validateMcpEndpointUrl(endpointUrl, {
    allowLocalhost: options.allowLocalhost,
  });
  return {
    capabilities: ['tools.list', 'tools.call'],
    endpointUrl: validatedUrl.toString(),
    serverVersion: null,
    tools: parseMcpDiscoveryPayload(rawPayload),
  };
}

function parseTool(rawTool: unknown): DiscoveredMcpTool {
  if (!isPlainObject(rawTool)) {
    throw new McpDiscoveryError(
      'MALFORMED_TOOL_ENTRY',
      'Each MCP tool must be an object.',
    );
  }
  const description = boundedText(
    typeof rawTool.description === 'string' ? rawTool.description : '',
    2_000,
  );
  const rawTitle = typeof rawTool.title === 'string' ? rawTool.title : '';
  const title = boundedText(rawTitle, 200) || null;
  return {
    annotations: normalizeAnnotations(rawTool.annotations),
    description,
    inputSchema: normalizeMcpToolSchema(rawTool.inputSchema ?? rawTool.schema),
    name: normalizeMcpToolName(
      typeof rawTool.name === 'string' ? rawTool.name : '',
    ),
    outputSchema: rawTool.outputSchema === undefined
      ? null
      : normalizeMcpToolSchema(rawTool.outputSchema),
    title,
  };
}

function normalizeSchemaNode(
  raw: unknown,
  depth: number,
  state: NormalizationState,
  expandRefs = true,
): Record<string, unknown> | boolean {
  state.nodes += 1;
  if (depth > MAX_SCHEMA_DEPTH || state.nodes > MAX_SCHEMA_NODES) {
    throw invalidSchema();
  }
  if (typeof raw === 'boolean') return raw;
  if (!isPlainObject(raw)) throw invalidSchema();
  const source = raw;
  if (source.$schema !== undefined
    && (!isPlainObject(state.rootRaw) || source.$schema !== state.rootRaw.$schema)) throw invalidSchema();
  if (isPlainObject(state.rootRaw) && state.rootRaw.$schema === 'https://json-schema.org/draft/2020-12/schema'
    && (Array.isArray(source.items) || source.additionalItems !== undefined)) throw invalidSchema();
  if (source.propertyNames !== undefined && !isUnconstrainedPropertyNames(source.propertyNames)) {
    throw invalidSchema();
  }
  if (['$id', '$anchor', '$dynamicRef', '$dynamicAnchor', '$recursiveRef', '$recursiveAnchor',
    'prefixItems', 'unevaluatedProperties', 'unevaluatedItems', 'patternProperties',
    'dependentRequired', 'dependentSchemas', 'dependencies', 'contains',
    'minContains', 'maxContains', 'uniqueItems', 'multipleOf', 'not', 'if', 'then', 'else',
  ].some((key) => key in source)) throw invalidSchema();
  if (source.$ref !== undefined) {
    if (typeof source.$ref !== 'string') throw invalidSchema();
    const target = resolveJsonPointer(state.rootRaw, source.$ref);
    if (typeof target !== 'boolean' && !isPlainObject(target)) throw invalidSchema();
    const { $ref, ...siblings } = source;
    const local = normalizeSchemaNode(state.ignoreRefSiblings ? {} : siblings, depth + 1, state, expandRefs);
    if (typeof local === 'boolean') throw invalidSchema();
    if (!expandRefs || state.visitedRefs.has($ref as string)) {
      if (isPlainObject(target) && target.nullable !== true && local.type === undefined) {
        const type = normalizeType(target.type);
        if (type !== undefined) local.type = type;
      }
      return { ...local, $ref };
    }
    state.visitedRefs.add($ref as string);
    try {
      const resolved = normalizeSchemaNode(target, depth + 1, state, expandRefs);
      if (Object.keys(local).length === 0) return resolved;
      const annotations = Object.fromEntries(Object.entries(local).filter(([key]) =>
        ['title', 'description', 'default', '$defs', 'definitions', '$schema'].includes(key)));
      const constraints = Object.fromEntries(Object.entries(local).filter(([key]) =>
        !['title', 'description', 'default', '$defs', 'definitions', '$schema'].includes(key)));
      if (Object.keys(constraints).length === 0 && typeof resolved !== 'boolean') {
        return { ...resolved, ...annotations };
      }
      return { ...annotations, allOf: [resolved, constraints] };
    } finally {
      state.visitedRefs.delete($ref as string);
    }
  }
  const normalized: Record<string, unknown> = {};
  if (typeof source.$schema === 'string') normalized.$schema = source.$schema;
  const type = normalizeType(source.type);
  if (type !== undefined) normalized.type = type;
  if (typeof source.title === 'string') normalized.title = boundedText(source.title, 200);
  if (typeof source.description === 'string') {
    normalized.description = boundedText(source.description, 4_000);
  }
  if (typeof source.format === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(source.format)) {
    normalized.format = source.format;
  }
  if (source.pattern !== undefined) {
    if (typeof source.pattern !== 'string') throw invalidSchema();
    if (isBoundedSchemaPattern(source.pattern)) normalized.pattern = source.pattern;
  }
  if (source.nullable !== undefined && typeof source.nullable !== 'boolean') throw invalidSchema();
  if (source.nullable === true) {
    normalized.nullable = true;
  }
  for (const key of [
    'maximum', 'maxItems', 'maxLength', 'minimum', 'minItems', 'minLength',
    'minProperties', 'maxProperties', 'exclusiveMinimum', 'exclusiveMaximum',
  ]) {
    const value = source[key];
    if (value !== undefined) {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidSchema();
      if (['maxItems', 'maxLength', 'minItems', 'minLength', 'minProperties', 'maxProperties'].includes(key)
        && (!Number.isInteger(value) || value < 0)) throw invalidSchema();
      normalized[key] = value;
    }
  }
  if (source.enum !== undefined) {
    if (!Array.isArray(source.enum)) throw invalidSchema();
    if (source.enum.length < 1 || source.enum.length > 100) throw invalidSchema();
    normalized.enum = source.enum.map(normalizeLiteral);
  }
  if ('const' in source) normalized.const = normalizeLiteral(source.const);
  if ('default' in source) normalized.default = normalizeLiteral(source.default);
  if (source.items !== undefined) {
    if (Array.isArray(source.items)) {
      normalized.items = source.items.map((item) => normalizeSchemaNode(item, depth + 1, state, expandRefs));
    } else {
      normalized.items = normalizeSchemaNode(source.items, depth + 1, state, expandRefs);
    }
  }
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    const value = source[key];
    if (value !== undefined) {
      if (!Array.isArray(value) || value.length < 1 || value.length > 20) {
        throw invalidSchema();
      }
      normalized[key] = value.map((entry) =>
        normalizeSchemaNode(entry, depth + 1, state, expandRefs));
    }
  }
  if (source.properties !== undefined) {
    if (!isPlainObject(source.properties)) throw invalidSchema();
    const entries = Object.entries(source.properties);
    if (entries.length > 100) throw invalidSchema();
    normalized.properties = Object.fromEntries(
      entries
        .map(([name, schema]) => {
          if (!isSafePropertyName(name)) throw invalidSchema();
          return [name, normalizeSchemaNode(schema, depth + 1, state, expandRefs)] as const;
        })
        .sort(([left], [right]) => left.localeCompare(right, 'en')),
    );
  }
  if (source.required !== undefined) {
    if (!Array.isArray(source.required) || source.required.length > 100) {
      throw invalidSchema();
    }
    const required = Array.from(new Set(source.required.map((name) => {
      if (typeof name !== 'string' || !isSafePropertyName(name)) throw invalidSchema();
      return name;
    }))).sort((left, right) => left.localeCompare(right, 'en'));
    if (required.length > 0) {
      normalized.required = required;
    }
  }
  for (const key of ['additionalProperties', 'additionalItems']) {
    if (source[key] !== undefined) {
      normalized[key] = normalizeSchemaNode(source[key], depth + 1, state, expandRefs);
    }
  }
  for (const key of ['$defs', 'definitions']) {
    const definitions = source[key];
    if (definitions === undefined) continue;
    if (!isPlainObject(definitions)) throw invalidSchema();
    normalized[key] = Object.fromEntries(Object.entries(definitions).map(([name, entry]) => {
      if (!isSafePropertyName(name)) throw invalidSchema();
      return [name, normalizeSchemaNode(entry, depth + 1, state, false)];
    }));
  }
  return normalized;
}

function normalizeType(value: unknown): string | string[] | undefined {
  if (typeof value === 'string') {
    if (!SCALAR_TYPES.has(value)) throw invalidSchema();
    return value;
  }
  if (Array.isArray(value)) {
    const types = Array.from(new Set(value));
    if (
      types.length < 1
      || types.length > SCALAR_TYPES.size
      || types.some((entry) => typeof entry !== 'string' || !SCALAR_TYPES.has(entry))
    ) throw invalidSchema();
    return types.sort();
  }
  if (value !== undefined) throw invalidSchema();
  return undefined;
}

function assertRawSchemaBounds(root: unknown): void {
  const stack = [{ value: root, depth: 0 }];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    nodes += 1;
    if (nodes > MAX_SCHEMA_NODES || current.depth > MAX_SCHEMA_DEPTH) throw invalidSchema();
    if (current.value && typeof current.value === 'object') {
      for (const value of Object.values(current.value)) {
        stack.push({ value, depth: current.depth + 1 });
      }
    }
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(root);
  } catch {
    throw invalidSchema();
  }
  if (typeof serialized !== 'string') throw invalidSchema();
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SCHEMA_BYTES) {
    throw new McpDiscoveryError('TOOL_SCHEMA_TOO_LARGE', 'The MCP tool schema exceeds the size limit.');
  }
}

function collectRootPropertyNames(
  schema: unknown,
  root: Record<string, unknown>,
  seen = new Set<unknown>(),
): Set<string> {
  const names = new Set<string>();
  if (!isPlainObject(schema) || seen.has(schema)) return names;
  seen.add(schema);
  if (isPlainObject(schema.properties)) {
    for (const name of Object.keys(schema.properties)) names.add(name);
  }
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) if (typeof name === 'string') names.add(name);
  }
  const branches = ['allOf', 'anyOf', 'oneOf'].flatMap((key) =>
    Array.isArray(schema[key]) ? schema[key] : []);
  if (typeof schema.$ref === 'string') branches.push(resolveJsonPointer(root, schema.$ref));
  for (const branch of branches) {
    for (const name of Array.from(collectRootPropertyNames(branch, root, seen))) names.add(name);
  }
  return names;
}

function assertNormalizedRefs(schema: unknown, root: Record<string, unknown>): void {
  if (!isPlainObject(schema)) return;
  if (typeof schema.$ref === 'string') {
    const target = resolveJsonPointer(root, schema.$ref);
    if (typeof target !== 'boolean' && !isPlainObject(target)) throw invalidSchema();
  }
  for (const key of ['properties', '$defs', 'definitions']) {
    const map = schema[key];
    if (isPlainObject(map)) {
      for (const entry of Object.values(map)) assertNormalizedRefs(entry, root);
    }
  }
  for (const key of ['items', 'additionalItems', 'additionalProperties', 'allOf', 'anyOf', 'oneOf']) {
    const child = schema[key];
    if (Array.isArray(child)) {
      for (const entry of child) assertNormalizedRefs(entry, root);
    } else {
      assertNormalizedRefs(child, root);
    }
  }
}

function normalizeLiteral(value: unknown): unknown {
  if (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value))
  ) return value;
  if (Array.isArray(value)) {
    if (value.length > 100) throw invalidSchema();
    return value.map(normalizeLiteral);
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length > 100) throw invalidSchema();
    return Object.fromEntries(entries.map(([key, entry]) => {
      if (!isSafePropertyName(key)) throw invalidSchema();
      return [key, normalizeLiteral(entry)];
    }));
  }
  throw invalidSchema();
}

function normalizeAnnotations(value: unknown): Record<string, boolean> {
  if (!isPlainObject(value)) return {};
  const annotations: Record<string, boolean> = {};
  for (const key of [
    'destructiveHint', 'idempotentHint', 'openWorldHint', 'readOnlyHint',
  ]) {
    const hint = value[key];
    if (typeof hint === 'boolean') annotations[key] = hint;
  }
  return annotations;
}

function assertBoundedSchema(schema: Record<string, unknown>): void {
  const serialized = JSON.stringify(schema);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SCHEMA_BYTES) {
    throw new McpDiscoveryError(
      'TOOL_SCHEMA_TOO_LARGE',
      'The MCP tool schema exceeds the size limit.',
    );
  }
}

function boundedText(value: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized) return '';
  if (normalized.length > maximum) return normalized.slice(0, maximum);
  return normalized;
}

/**
 * A pattern the bounded matcher cannot run is dropped rather than costing the tool:
 * the endpoint still validates its own arguments, and the untrusted expression is
 * never evaluated here.
 */
function isBoundedSchemaPattern(pattern: string): boolean {
  try {
    compileBoundedSchemaPattern(pattern);
    return true;
  } catch {
    return false;
  }
}

function isUnconstrainedPropertyNames(value: unknown): boolean {
  if (value === true) return true;
  if (!isPlainObject(value)) return false;
  return Object.keys(value).every((key) => ['description', 'title', 'type'].includes(key))
    && (value.type === undefined || value.type === 'string');
}

function isSafePropertyName(value: string): boolean {
  return value.length >= 1
    && value.length <= 128
    && !['__proto__', 'constructor', 'prototype'].includes(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function invalidSchema(): McpDiscoveryError {
  return new McpDiscoveryError(
    'INVALID_TOOL_SCHEMA',
    'The MCP tool schema is invalid or unsupported.',
  );
}
