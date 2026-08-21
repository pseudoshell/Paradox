import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';

export interface ConnectorToolRecord {
  annotations: Record<string, boolean>;
  createdAt: string;
  description: string;
  discoveredAt: string;
  enabled: boolean;
  inputSchema: Record<string, unknown>;
  installationId: ProductId;
  name: string;
  outputSchema: Record<string, unknown> | null;
  schemaHash: string;
  title: string | null;
  updatedAt: string;
  workspaceId: ProductId;
}

export interface ReplaceConnectorTool {
  annotations: Record<string, boolean>;
  description: string;
  input_schema: Record<string, unknown>;
  name: string;
  output_schema: Record<string, unknown> | null;
  schema_hash: string;
  title: string | null;
}

export interface ConnectorToolRepository {
  authorize(
    context: ActorContext,
    installationId: ProductId,
    toolName: string,
    schemaHash: string,
  ): Promise<ConnectorToolRecord>;
  list(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ConnectorToolRecord[]>;
  replace(
    context: ActorContext,
    installationId: ProductId,
    tools: ReplaceConnectorTool[],
    discoveredAt: string,
  ): Promise<ConnectorToolRecord[]>;
}

export class ConnectorToolRepositoryError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'ConnectorToolRepositoryError';
    this.code = code;
    this.retryable = retryable;
  }
}
