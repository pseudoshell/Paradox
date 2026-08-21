import { validateMcpEndpointUrl } from './egress-policy.ts';

const MAX_SCHEMA_BYTES = 32 * 1024;
const MAX_SCHEMA_DEPTH = 12;
const MAX_SCHEMA_NODES = 1_000;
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

export function normalizeMcpToolSchema(
  rawSchema: unknown,
): Record<string, unknown> {
  const state = { nodes: 0 };
  const normalized = normalizeSchemaNode(rawSchema, 0, state, true);
  normalized.type = 'object';
  normalized.additionalProperties = false;
  assertBoundedSchema(normalized);
  return normalized;
}

export function parseMcpDiscoveryPayload(raw: unknown): DiscoveredMcpTool[] {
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

  const tools = rawTools.map((rawTool) => parseTool(rawTool));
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
  return tools.sort((left, right) => left.name.localeCompare(right.name, 'en'));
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
  const description = typeof rawTool.description === 'string'
    ? rawTool.description.trim()
    : '';
  const title = typeof rawTool.title === 'string' && rawTool.title.trim()
    ? rawTool.title.trim()
    : null;
  if (description.length > 2_000 || (title?.length ?? 0) > 200) {
    throw new McpDiscoveryError(
      'TOOL_METADATA_TOO_LARGE',
      'The MCP tool metadata exceeds the size limit.',
    );
  }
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
  state: { nodes: number },
  root = false,
): Record<string, unknown> {
  state.nodes += 1;
  if (depth > MAX_SCHEMA_DEPTH || state.nodes > MAX_SCHEMA_NODES || !isPlainObject(raw)) {
    throw invalidSchema();
  }
  const normalized: Record<string, unknown> = {};
  const type = normalizeType(raw.type);
  if (type !== undefined) normalized.type = type;
  if (typeof raw.title === 'string') normalized.title = boundedText(raw.title, 200);
  if (typeof raw.description === 'string') {
    normalized.description = boundedText(raw.description, 1_000);
  }
  if (typeof raw.format === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(raw.format)) {
    normalized.format = raw.format;
  }
  for (const key of [
    'maximum', 'maxItems', 'maxLength', 'minimum', 'minItems', 'minLength',
  ]) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) normalized[key] = value;
  }
  if (Array.isArray(raw.enum)) {
    if (raw.enum.length > 100) throw invalidSchema();
    normalized.enum = raw.enum.map(normalizeLiteral);
  }
  if ('const' in raw) normalized.const = normalizeLiteral(raw.const);
  if ('default' in raw) normalized.default = normalizeLiteral(raw.default);
  if (raw.items !== undefined) {
    normalized.items = normalizeSchemaNode(raw.items, depth + 1, state);
  }
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    const value = raw[key];
    if (value !== undefined) {
      if (!Array.isArray(value) || value.length < 1 || value.length > 20) {
        throw invalidSchema();
      }
      normalized[key] = value.map((entry) =>
        normalizeSchemaNode(entry, depth + 1, state));
    }
  }
  if (raw.properties !== undefined) {
    if (!isPlainObject(raw.properties)) throw invalidSchema();
    const entries = Object.entries(raw.properties);
    if (entries.length > 100) throw invalidSchema();
    normalized.properties = Object.fromEntries(
      entries
        .map(([name, schema]) => {
          if (!isSafePropertyName(name)) throw invalidSchema();
          return [name, normalizeSchemaNode(schema, depth + 1, state)] as const;
        })
        .sort(([left], [right]) => left.localeCompare(right, 'en')),
    );
  } else if (root) {
    normalized.properties = {};
  }
  if (raw.required !== undefined) {
    if (!Array.isArray(raw.required) || raw.required.length > 100) {
      throw invalidSchema();
    }
    const required = Array.from(new Set(raw.required.map((name) => {
      if (typeof name !== 'string' || !isSafePropertyName(name)) throw invalidSchema();
      return name;
    }))).sort((left, right) => left.localeCompare(right, 'en'));
    const properties = normalized.properties as Record<string, unknown> | undefined;
    if (properties && required.some((name) => !(name in properties))) throw invalidSchema();
    if (required.length > 0) normalized.required = required;
  }
  if (normalized.type === 'object' || root) normalized.additionalProperties = false;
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
  return undefined;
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
  if (!normalized || normalized.length > maximum) throw invalidSchema();
  return normalized;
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
