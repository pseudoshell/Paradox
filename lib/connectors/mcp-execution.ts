import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { parseConnectorInstallationId } from './validation.ts';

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
  arguments: z.record(z.unknown()).default({}),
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
      for (const value of Object.values(current.value)) {
        stack.push({ depth: current.depth + 1, value });
      }
    }
  }
}

function matchesSchema(value: unknown, schema: Record<string, unknown>): boolean {
  for (const branch of asSchemaArray(schema.allOf)) {
    if (!matchesSchema(value, branch)) return false;
  }
  const anyOf = asSchemaArray(schema.anyOf);
  if (anyOf.length > 0 && !anyOf.some((branch) => matchesSchema(value, branch))) {
    return false;
  }
  const oneOf = asSchemaArray(schema.oneOf);
  if (oneOf.length > 0
    && oneOf.filter((branch) => matchesSchema(value, branch)).length !== 1) {
    return false;
  }
  if ('const' in schema && !equalJson(value, schema.const)) return false;
  if (Array.isArray(schema.enum)
    && !schema.enum.some((candidate) => equalJson(value, candidate))) return false;
  if (!matchesType(value, schema.type)) return false;

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) return false;
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) return false;
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) return false;
    if (typeof schema.maximum === 'number' && value > schema.maximum) return false;
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) return false;
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) return false;
    if (isRecord(schema.items)
      && value.some((item) => !matchesSchema(item, schema.items as Record<string, unknown>))) {
      return false;
    }
  }
  if (isRecord(value)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const required = Array.isArray(schema.required)
      ? schema.required.filter((name): name is string => typeof name === 'string')
      : [];
    if (required.some((name) => !(name in value))) return false;
    for (const [name, entry] of Object.entries(value)) {
      const propertySchema = properties[name];
      if (!isRecord(propertySchema) || !matchesSchema(entry, propertySchema)) return false;
    }
  }
  return true;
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

function asSchemaArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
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
