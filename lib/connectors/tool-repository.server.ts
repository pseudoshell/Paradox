import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  ConnectorToolRepositoryError,
  type ConnectorToolRecord,
  type ConnectorToolRepository,
  type ReplaceConnectorTool,
} from './tool-repository';

const toolRowSchema = z.object({
  annotations: z.record(z.string(), z.boolean()),
  created_at: z.string().datetime({ offset: true }),
  description: z.string().max(2_000),
  discovered_at: z.string().datetime({ offset: true }),
  enabled: z.boolean(),
  input_schema: z.record(z.string(), z.unknown()),
  installation_id: z.string().uuid(),
  name: z.string().min(1).max(128),
  output_schema: z.record(z.string(), z.unknown()).nullable(),
  schema_hash: z.string().regex(/^[0-9a-f]{64}$/),
  title: z.string().min(1).max(200).nullable(),
  updated_at: z.string().datetime({ offset: true }),
  workspace_id: z.string().uuid(),
});

export class SupabaseConnectorToolRepository implements ConnectorToolRepository {
  async authorize(
    context: ActorContext,
    installationId: ProductId,
    toolName: string,
    schemaHash: string,
  ): Promise<ConnectorToolRecord> {
    const data = await this.singleRpc('connector_tool_authorize', {
      target_actor_id: context.actorId,
      target_installation_id: installationId,
      target_schema_hash: schemaHash,
      target_session_id: context.sessionId,
      target_tool_name: toolName,
      target_workspace_id: context.workspaceId,
    });
    return parseTool(data);
  }

  async list(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ConnectorToolRecord[]> {
    const { data, error } = await createSupabaseAdminClient().rpc(
      'connector_tool_list',
      {
        target_actor_id: context.actorId,
        target_installation_id: installationId,
        target_workspace_id: context.workspaceId,
      },
    );
    if (error || !data) throw mapRepositoryError(error);
    try {
      return data.map(parseTool);
    } catch {
      throw unavailableError();
    }
  }

  async replace(
    context: ActorContext,
    installationId: ProductId,
    tools: ReplaceConnectorTool[],
    discoveredAt: string,
  ): Promise<ConnectorToolRecord[]> {
    const { data, error } = await createSupabaseAdminClient().rpc(
      'connector_tools_replace',
      {
        target_actor_id: context.actorId,
        target_discovered_at: discoveredAt,
        target_installation_id: installationId,
        target_session_id: context.sessionId,
        target_tools: tools as unknown as Json,
        target_workspace_id: context.workspaceId,
      },
    );
    if (error || !data) throw mapRepositoryError(error);
    try {
      return data.map(parseTool);
    } catch {
      throw unavailableError();
    }
  }

  private async singleRpc<
    Name extends 'connector_tool_authorize',
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const { data, error } = await createSupabaseAdminClient().rpc(name, args).single();
    if (error || !data) throw mapRepositoryError(error);
    return data;
  }
}

export const connectorToolRepository = new SupabaseConnectorToolRepository();

function parseTool(value: unknown): ConnectorToolRecord {
  try {
    const row = toolRowSchema.parse(value);
    return {
      annotations: row.annotations,
      createdAt: row.created_at,
      description: row.description,
      discoveredAt: row.discovered_at,
      enabled: row.enabled,
      inputSchema: row.input_schema,
      installationId: row.installation_id as ProductId,
      name: row.name,
      outputSchema: row.output_schema,
      schemaHash: row.schema_hash,
      title: row.title,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(
  error: { code?: string } | null,
): ConnectorToolRepositoryError {
  if (error?.code === '42501') {
    return new ConnectorToolRepositoryError(
      'CONNECTOR_TOOL_FORBIDDEN',
      'Connector tool access is not permitted.',
    );
  }
  if (error?.code === 'P0002') {
    return new ConnectorToolRepositoryError(
      'CONNECTOR_NOT_FOUND',
      'The connector installation was not found.',
    );
  }
  if (error?.code === 'P0007') {
    return new ConnectorToolRepositoryError(
      'CONNECTOR_TOOL_NOT_ALLOWLISTED',
      'The connector tool is not allowlisted.',
    );
  }
  if (error?.code === '22023') {
    return new ConnectorToolRepositoryError(
      'INVALID_CONNECTOR_TOOL',
      'The connector tool request is invalid.',
    );
  }
  return unavailableError();
}

function unavailableError(): ConnectorToolRepositoryError {
  return new ConnectorToolRepositoryError(
    'CONNECTOR_TOOL_PERSISTENCE_UNAVAILABLE',
    'Connector tool persistence is temporarily unavailable.',
    true,
  );
}
