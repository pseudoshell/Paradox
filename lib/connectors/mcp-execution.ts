import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { parseConnectorInstallationId } from './validation.ts';
import { normalizeMcpToolSchema, resolveJsonPointer } from './mcp-discovery.ts';
import { compileBoundedSchemaPattern, McpSchemaPatternLimitError } from './mcp-schema-pattern.ts';

const MAX_ARGUMENT_BYTES = 64 * 1024;
const MAX_ARGUMENT_DEPTH = 20;
const MAX_ARGUMENT_NODES = 5_000;
const RETRYABLE_INFRASTRUCTURE_FAILURES = new Set([
  'CONNECTOR_TOOL_PERSISTENCE_UNAVAILABLE',
  'EGRESS_DNS_UNAVAILABLE',
  'EGRESS_UNAVAILABLE',
  'MCP_CONNECTION_UNAVAILABLE',
]);

const toolCallSchema = z.object({
  arguments: z.record(z.string(), z.unknown()).default({}),
  installationId: z.unknown(),
  schemaHash: z.string().regex(/^[0-9a-f]{64}$/),
  toolName: z.string().min(1).max(128).regex(/^[A-Za-z0-9_.-]+$/),
}).strict();

export interface McpToolCallRequest {
  arguments: Record<string, unknown>;
  installationId: ProductId;
  schemaHash: string;
  toolName: string;
}

export interface ResolvedMcpConnection {
  accessToken: string | null;
  allowLocalhost: boolean;
  endpointUrl: string;
  installationId: ProductId;
}

export interface McpConnectionResolver {
  resolve(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ResolvedMcpConnection>;
}

export interface McpToolAuthorizer {
  authorize(
    context: ActorContext,
    installationId: ProductId,
    toolName: string,
    schemaHash: string,
  ): Promise<{ inputSchema: Record<string, unknown> }>;
}

export interface McpExecutionTransportInput extends ResolvedMcpConnection {
  arguments: Record<string, unknown>;
  toolName: string;
}

export interface McpExecutionReceipt {
  installationId: ProductId;
  result: unknown;
  schemaHash: string;
  toolName: string;
}

export class McpExecutionError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'McpExecutionError';
    this.code = code;
    this.retryable = retryable;
  }
}

type ContextResolver = () => Promise<ActorContext>;
type McpExecutor = (input: McpExecutionTransportInput) => Promise<unknown>;

export class ConnectorMcpExecutionService {
  private readonly resolveContext: ContextResolver;
  private readonly toolAuthorizer: McpToolAuthorizer;
  private readonly connectionResolver: McpConnectionResolver;
  private readonly executeTool: McpExecutor;

  constructor(
    resolveContext: ContextResolver,
    toolAuthorizer: McpToolAuthorizer,
    connectionResolver: McpConnectionResolver,
    executeTool: McpExecutor,
  ) {
    this.resolveContext = resolveContext;
    this.toolAuthorizer = toolAuthorizer;
    this.connectionResolver = connectionResolver;
    this.executeTool = executeTool;
  }

  async execute(input: unknown): Promise<McpExecutionReceipt> {
    const request = parseMcpToolCall(input);
    const context = await this.resolveContext();
    let tool: { inputSchema: Record<string, unknown> };
    try {
      tool = await this.toolAuthorizer.authorize(
        context,
        request.installationId,
        request.toolName,
        request.schemaHash,
      );
    } catch (error) {
      throw mapExecutionError(error);
    }
    try {
      normalizeMcpToolSchema(tool.inputSchema);
    } catch {
      throw new McpExecutionError(
        'MCP_UNSUPPORTED_TOOL_SCHEMA',
        'The allowlisted MCP schema is invalid or unsupported.',
      );
    }
    if (!matchesSchema(request.arguments, tool.inputSchema)) {
      throw new McpExecutionError(
        'MCP_ARGUMENTS_SCHEMA_MISMATCH',
        'The MCP tool arguments do not match the allowlisted schema.',
      );
    }

    let connection: ResolvedMcpConnection;
    try {
      connection = await this.connectionResolver.resolve(
        context,
        request.installationId,
      );
    } catch (error) {
      throw mapExecutionError(error);
    }
    try {
      const result = await this.executeTool({
        ...connection,
        arguments: request.arguments,
        toolName: request.toolName,
      });
      return {
        installationId: request.installationId,
        result,
        schemaHash: request.schemaHash,
        toolName: request.toolName,
      };
    } catch (error) {
      throw mapExecutionError(error);
    }
  }
}

export function parseMcpToolCall(input: unknown): McpToolCallRequest {
  try {
    const parsed = toolCallSchema.parse(input);
    const installationId = parseConnectorInstallationId(parsed.installationId);
    const args = parsed.arguments ?? {};
    assertBoundedJson(args, MAX_ARGUMENT_BYTES, 'MCP_ARGUMENTS_TOO_LARGE');
    assertJsonComplexity(args);
    return {
      arguments: args,
      installationId,
      schemaHash: parsed.schemaHash,
      toolName: parsed.toolName,
    };
  } catch (error) {
    if (error instanceof McpExecutionError) throw error;
    throw new McpExecutionError(
      'INVALID_MCP_TOOL_CALL',
      'The MCP tool call is invalid.',
    );
  }
}

export function assertBoundedJson(
  value: unknown,
  maximum: number,
  code: string,
): void {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new McpExecutionError(code, 'The MCP payload is invalid.');
  }
  if (
    typeof serialized !== 'string'
    || new TextEncoder().encode(serialized).byteLength > maximum
  ) {
    throw new McpExecutionError(code, 'The MCP payload exceeds the size limit.');
  }
}

function assertJsonComplexity(root: unknown): void {
  const stack = [{ depth: 0, value: root }];
  let nodes = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    nodes += 1;
    if (nodes > MAX_ARGUMENT_NODES || current.depth > MAX_ARGUMENT_DEPTH) {
      throw new McpExecutionError(
        'MCP_ARGUMENTS_TOO_COMPLEX',
        'The MCP arguments exceed the complexity limit.',
      );
    }
    if (current.value && typeof current.value === 'object') {
      if (Array.isArray(current.value)) {
        for (let index = 0; index < current.value.length; index += 1) {
          if (!Object.prototype.hasOwnProperty.call(current.value, index)) {
            throw new McpExecutionError('INVALID_MCP_TOOL_CALL', 'The MCP arguments cannot contain sparse arrays.');
          }
        }
      } else if (![Object.prototype, null].includes(Object.getPrototypeOf(current.value))) {
        throw new McpExecutionError('INVALID_MCP_TOOL_CALL', 'The MCP arguments must contain plain JSON objects.');
      }
      for (const [name, value] of Object.entries(current.value)) {
        if (['__proto__', 'constructor', 'prototype'].includes(name)) {
          throw new McpExecutionError('MCP_ARGUMENTS_SCHEMA_MISMATCH', 'The MCP tool arguments contain unsafe property names.');
        }
        if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
          throw new McpExecutionError('INVALID_MCP_TOOL_CALL', 'The MCP arguments must contain safe JSON values.');
        }
        stack.push({ depth: current.depth + 1, value });
      }
    } else if (typeof current.value === 'number' && !Number.isFinite(current.value)) {
      throw new McpExecutionError('INVALID_MCP_TOOL_CALL', 'The MCP arguments must contain finite JSON numbers.');
    }
  }
}

function matchesSchema(
  value: unknown,
  schema: Record<string, unknown> | boolean,
  rootSchema: Record<string, unknown> | boolean = schema,
  state: { steps: number; active: Map<Record<string, unknown>, Set<unknown>>; depth: number; patternBudget: { remaining: number } } = {
    steps: 0, active: new Map(), depth: 0, patternBudget: { remaining: 1_000_000 },
  },
): boolean {
  state.steps += 1;
  if (state.steps > 50_000 || state.depth > 100) {
    throw new McpExecutionError('MCP_SCHEMA_VALIDATION_TOO_COMPLEX', 'The MCP schema validation exceeds the complexity limit.');
  }
  if (typeof schema === 'boolean') return schema;
  const activeValues = state.active.get(schema) ?? new Set<unknown>();
  if (activeValues.has(value)) {
    throw new McpExecutionError('MCP_UNSUPPORTED_TOOL_SCHEMA', 'The MCP schema contains a non-progressing reference cycle.');
  }
  activeValues.add(value);
  state.active.set(schema, activeValues);
  state.depth += 1;
  try {
    if (typeof schema.$ref === 'string') {
      const resolved = resolveJsonPointer(rootSchema, schema.$ref);
      if (!isSchema(resolved) || !matchesSchema(value, resolved, rootSchema, state)) return false;
      if (isRecord(rootSchema) && rootSchema.$schema === 'http://json-schema.org/draft-07/schema#') return true;
    }

    for (const branch of asSchemaArray(schema.allOf)) {
      if (!matchesSchema(value, branch, rootSchema, state)) return false;
    }
    const anyOf = asSchemaArray(schema.anyOf);
    if (anyOf.length > 0 && !anyOf.some((branch) => matchesSchema(value, branch, rootSchema, state))) {
      return false;
    }
    const oneOf = asSchemaArray(schema.oneOf);
    if (oneOf.length > 0
      && oneOf.filter((branch) => matchesSchema(value, branch, rootSchema, state)).length !== 1) {
      return false;
    }
    if ('const' in schema && !equalJson(value, schema.const)) return false;
    if (Array.isArray(schema.enum)
      && !schema.enum.some((candidate) => equalJson(value, candidate))) return false;
    if (schema.nullable === true && value === null) return true;
    if (!matchesType(value, schema.type)) return false;

    if (typeof value === 'string') {
      const length = Array.from(value).length;
      if (typeof schema.minLength === 'number' && length < schema.minLength) return false;
      if (typeof schema.maxLength === 'number' && length > schema.maxLength) return false;
      if (typeof schema.pattern === 'string') {
        try {
          const regex = compileBoundedSchemaPattern(schema.pattern);
          if (!regex.test(value, state.patternBudget)) return false;
        } catch (error) {
          if (error instanceof McpSchemaPatternLimitError) {
            throw new McpExecutionError('MCP_SCHEMA_VALIDATION_TOO_COMPLEX', 'The MCP schema pattern validation exceeds the complexity limit.');
          }
          throw new McpExecutionError('MCP_UNSUPPORTED_TOOL_SCHEMA', 'The MCP schema pattern is invalid or unsupported.');
        }
      }
    }
    if (typeof value === 'number') {
      if (typeof schema.minimum === 'number' && value < schema.minimum) return false;
      if (typeof schema.maximum === 'number' && value > schema.maximum) return false;
      if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) return false;
      if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) return false;
    }
    if (Array.isArray(value)) {
      if (typeof schema.minItems === 'number' && value.length < schema.minItems) return false;
      if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) return false;
      if (isSchema(schema.items)
        && value.some((item) => !matchesSchema(item, schema.items as Record<string, unknown> | boolean, rootSchema, state))) {
        return false;
      }
      if (Array.isArray(schema.items)) {
        for (let i = 0; i < schema.items.length; i++) {
          const itemSchema = schema.items[i];
          if (i < value.length && isSchema(itemSchema)) {
            if (!matchesSchema(value[i], itemSchema, rootSchema, state)) return false;
          }
        }
        if (isSchema(schema.additionalItems)) {
          for (let index = schema.items.length; index < value.length; index += 1) {
            if (!matchesSchema(value[index], schema.additionalItems, rootSchema, state)) return false;
          }
        }
      }
    }
    if (isRecord(value)) {
      if (typeof schema.minProperties === 'number' && Object.keys(value).length < schema.minProperties) return false;
      if (typeof schema.maxProperties === 'number' && Object.keys(value).length > schema.maxProperties) return false;

      const properties = isRecord(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required)
        ? schema.required.filter((name): name is string => typeof name === 'string')
        : [];
      if (required.some((name) => !Object.prototype.hasOwnProperty.call(value, name))) return false;

      const additionalProperties = schema.additionalProperties;

      for (const [name, entry] of Object.entries(value)) {
        if (['__proto__', 'constructor', 'prototype'].includes(name)) return false;

        if (Object.prototype.hasOwnProperty.call(properties, name)) {
          const propertySchema = properties[name];
          if (typeof propertySchema === 'boolean') {
            if (!propertySchema) return false;
          } else if (isRecord(propertySchema)) {
            if (!matchesSchema(entry, propertySchema, rootSchema, state)) return false;
          }
        } else {
          if (additionalProperties === false) {
            return false;
          } else if (isRecord(additionalProperties)) {
            if (!matchesSchema(entry, additionalProperties, rootSchema, state)) return false;
          } else if (additionalProperties === true || additionalProperties === undefined) {
            continue;
          } else {
            return false;
          }
        }
      }
    }
    return true;
  } finally {
    activeValues.delete(value);
    state.depth -= 1;
  }
}

function matchesType(value: unknown, rawType: unknown): boolean {
  const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
  if (types.length === 0) return true;
  return types.some((type) => {
    if (type === 'null') return value === null;
    if (type === 'array') return Array.isArray(value);
    if (type === 'object') return isRecord(value);
    if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
    return typeof value === type;
  });
}

function isSchema(value: unknown): value is Record<string, unknown> | boolean {
  return typeof value === 'boolean' || isRecord(value);
}

function asSchemaArray(value: unknown): (Record<string, unknown> | boolean)[] {
  return Array.isArray(value) ? value.filter(isSchema) : [];
}

function equalJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => equalJson(value, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(right, key)
      && equalJson(left[key], right[key]),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mapExecutionError(error: unknown): McpExecutionError {
  if (error instanceof McpExecutionError) return error;
  const candidate = error as { code?: unknown; retryable?: unknown } | null;
  const code = typeof candidate?.code === 'string' ? candidate.code : '';
  if (code === 'CONNECTOR_TOOL_NOT_ALLOWLISTED') {
    return new McpExecutionError(
      code,
      'The connector tool is not allowlisted or its schema has changed.',
    );
  }
  if (code === 'CONNECTOR_TOOL_FORBIDDEN' || code === 'CONNECTOR_NOT_FOUND') {
    return new McpExecutionError(
      code,
      'The connector tool is not available for this workspace.',
    );
  }
  if (code === 'EGRESS_TIMEOUT') {
    return new McpExecutionError(
      'MCP_EXECUTION_TIMEOUT',
      'The connector tool request timed out.',
      true,
    );
  }
  return new McpExecutionError(
    'MCP_EXECUTION_UNAVAILABLE',
    'The connector tool is temporarily unavailable.',
    candidate?.retryable === true || RETRYABLE_INFRASTRUCTURE_FAILURES.has(code),
  );
}
