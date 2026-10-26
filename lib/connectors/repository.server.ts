import 'server-only';

import { z } from 'zod';
import type { ActorContext } from '@/lib/auth/context';
import type { ProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database, Json } from '@/lib/supabase/database.types';
import {
  ConnectorRepositoryError,
  type CloudConnectorRepository,
} from './repository';
import type {
  ConnectorCatalogPage,
  ConnectorCatalogRecord,
  ConnectorConfiguration,
  ConnectorInstallationPage,
  ConnectorInstallationRecord,
  InstallConnectorCommand,
  ListConnectorCatalogQuery,
  ListConnectorInstallationsQuery,
  RegisterCustomConnectorCommand,
} from './types';

const catalogRowSchema = z.object({
  allowed_capabilities: z.array(z.string()),
  auth_type: z.enum(['api-key', 'none', 'oauth']),
  category: z.string(),
  config_version: z.number().int().positive(),
  default_endpoint_url: z.string(),
  default_scopes: z.array(z.string()),
  description: z.string(),
  display_name: z.string(),
  enabled: z.boolean(),
  id: z.string(),
  updated_at: z.string(),
});
const installationStatusSchema = z.enum([
  'pending', 'authorizing', 'active', 'degraded', 'reauth_required',
  'disabled', 'revoking', 'revoked', 'failed',
]);
const installationRowSchema = z.object({
  auth_type: z.enum(['api-key', 'none', 'oauth']),
  catalog_config_version: z.number().int().positive(),
  catalog_id: z.string(),
  configuration: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  created_by_actor_id: z.string().uuid(),
  credential_id: z.string().uuid().nullable(),
  endpoint_url: z.string(),
  failure_code: z.string().nullable(),
  failure_summary: z.string().nullable(),
  id: z.string().uuid(),
  last_health_check_at: z.string().nullable(),
  last_tool_sync_at: z.string().nullable(),
  revision: z.number().int().positive(),
  revoked_at: z.string().nullable(),
  selected_capabilities: z.array(z.string()),
  status: installationStatusSchema,
  updated_at: z.string(),
  workspace_id: z.string().uuid(),
});

export class SupabaseCloudConnectorRepository implements CloudConnectorRepository {
  async registerCustom(
    context: ActorContext,
    command: RegisterCustomConnectorCommand,
  ): Promise<ConnectorInstallationRecord> {
    const envelope = command.credential;
    const data = await this.singleRpc('connector_register_custom', {
      proposed_audit_event_id: command.auditEventId,
      proposed_catalog_id: command.catalogId,
      proposed_credential_id: command.credentialId,
      proposed_installation_id: command.installationId,
      target_actor_id: context.actorId,
      target_algorithm: envelope?.algorithm ?? null,
      target_auth_type: command.authType,
      target_ciphertext: envelope?.ciphertext ?? null,
      target_data_nonce: envelope?.dataNonce ?? null,
      target_data_tag: envelope?.dataTag ?? null,
      target_description: command.description,
      target_display_name: command.displayName,
      target_endpoint_url: command.endpointUrl,
      target_envelope_version: envelope?.version ?? null,
      target_hint: envelope?.hint ?? null,
      target_idempotency_key: command.idempotencyKey,
      target_key_version: envelope?.keyVersion ?? null,
      target_request_hash: command.requestHash,
      target_scopes: command.scopes,
      target_workspace_id: context.workspaceId,
      target_wrapped_key: envelope?.wrappedKey ?? null,
      target_wrapping_nonce: envelope?.wrappingNonce ?? null,
      target_wrapping_tag: envelope?.wrappingTag ?? null,
    });
    return parseInstallation(data);
  }

  async disconnect(
    context: ActorContext,
    installationId: ProductId,
    credentialAuditIds: ProductId[],
  ): Promise<ConnectorInstallationRecord> {
    const data = await this.singleRpc('connector_disconnect', {
      proposed_credential_audit_ids: credentialAuditIds,
      target_actor_id: context.actorId,
      target_installation_id: installationId,
      target_workspace_id: context.workspaceId,
    });
    return parseInstallation(data);
  }

  async install(
    context: ActorContext,
    command: InstallConnectorCommand,
  ): Promise<ConnectorInstallationRecord> {
    const data = await this.singleRpc('connector_install', {
      proposed_installation_id: command.installationId,
      target_actor_id: context.actorId,
      target_catalog_id: command.catalogId,
      target_configuration: command.configuration as Json,
      target_credential_id: command.credentialId ?? null,
      target_idempotency_key: command.idempotencyKey ?? '',
      target_request_hash: command.requestHash,
      target_selected_capabilities: command.selectedCapabilities as Json,
      target_workspace_id: context.workspaceId,
    });
    return parseInstallation(data);
  }

  async readInstallation(
    context: ActorContext,
    installationId: ProductId,
  ): Promise<ConnectorInstallationRecord> {
    const data = await this.singleRpc('connector_installation_read', {
      target_actor_id: context.actorId,
      target_installation_id: installationId,
      target_workspace_id: context.workspaceId,
    });
    return parseInstallation(data);
  }

  async listCatalog(
    context: ActorContext,
    query: ListConnectorCatalogQuery,
  ): Promise<ConnectorCatalogPage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('connector_catalog_list', {
      target_actor_id: context.actorId,
      target_after_id: query.afterId,
      target_limit: query.limit + 1,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map(parseCatalog);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    return {
      items,
      nextId: hasNextPage && items.length > 0 ? items[items.length - 1].id : null,
    };
  }

  async listInstallations(
    context: ActorContext,
    query: ListConnectorInstallationsQuery,
  ): Promise<ConnectorInstallationPage> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc('connector_installation_list', {
      target_actor_id: context.actorId,
      target_cursor_id: query.cursor?.id ?? null,
      target_cursor_updated_at: query.cursor?.updatedAt ?? null,
      target_limit: query.limit + 1,
      target_workspace_id: context.workspaceId,
    });
    if (error || !data) throw mapRepositoryError(error);
    const records = data.map(parseInstallation);
    const hasNextPage = records.length > query.limit;
    const items = hasNextPage ? records.slice(0, query.limit) : records;
    const last = items.at(-1);
    return {
      items,
      nextCursor: hasNextPage && last
        ? { id: last.id, updatedAt: last.updatedAt }
        : null,
    };
  }

  async recordHealth(
    context: ActorContext,
    installationId: ProductId,
    expectedRevision: number,
    healthy: boolean,
    checkedAt: string,
  ): Promise<ConnectorInstallationRecord> {
    const data = await this.singleRpc('connector_health_record', {
      target_actor_id: context.actorId,
      target_checked_at: checkedAt,
      target_expected_revision: expectedRevision,
      target_healthy: healthy,
      target_installation_id: installationId,
      target_workspace_id: context.workspaceId,
    });
    return parseInstallation(data);
  }

  private async singleRpc<
    Name extends
      | 'connector_disconnect'
      | 'connector_health_record'
      | 'connector_install'
      | 'connector_installation_read'
      | 'connector_register_custom'
  >(
    name: Name,
    args: Database['public']['Functions'][Name]['Args'],
  ): Promise<unknown> {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args).single();
    if (error || !data) throw mapRepositoryError(error);
    return data;
  }
}

export const cloudConnectorRepository = new SupabaseCloudConnectorRepository();

function parseCatalog(value: unknown): ConnectorCatalogRecord {
  try {
    const row = catalogRowSchema.parse(value);
    return {
      allowedCapabilities: row.allowed_capabilities,
      authType: row.auth_type,
      category: row.category,
      configVersion: row.config_version,
      defaultEndpointUrl: row.default_endpoint_url,
      defaultScopes: row.default_scopes,
      description: row.description,
      displayName: row.display_name,
      enabled: row.enabled,
      id: row.id,
      updatedAt: row.updated_at,
    };
  } catch {
    throw unavailableError();
  }
}

function parseInstallation(value: unknown): ConnectorInstallationRecord {
  try {
    const row = installationRowSchema.parse(value);
    return {
      authType: row.auth_type,
      catalogConfigVersion: row.catalog_config_version,
      catalogId: row.catalog_id,
      configuration: row.configuration as ConnectorConfiguration,
      createdAt: row.created_at,
      createdByActorId: row.created_by_actor_id as ProductId,
      credentialId: row.credential_id as ProductId | null,
      endpointUrl: row.endpoint_url,
      failureCode: row.failure_code,
      failureSummary: row.failure_summary,
      id: row.id as ProductId,
      lastHealthCheckAt: row.last_health_check_at,
      lastToolSyncAt: row.last_tool_sync_at,
      revision: row.revision,
      revokedAt: row.revoked_at,
      selectedCapabilities: row.selected_capabilities,
      status: row.status,
      updatedAt: row.updated_at,
      workspaceId: row.workspace_id as ProductId,
    };
  } catch {
    throw unavailableError();
  }
}

function mapRepositoryError(
  error: { code?: string } | null,
): ConnectorRepositoryError {
  if (error?.code === '42501') {
    return new ConnectorRepositoryError(
      'CONNECTOR_FORBIDDEN', 'Connector access is not permitted.', false,
    );
  }
  if (error?.code === 'P0002') {
    return new ConnectorRepositoryError(
      'CONNECTOR_NOT_FOUND', 'The connector was not found.', false,
    );
  }
  if (error?.code === 'P0004') {
    return new ConnectorRepositoryError(
      'CONNECTOR_INVALID_STATE', 'The connector configuration is invalid.', false,
    );
  }
  if (error?.code === '23505') {
    return new ConnectorRepositoryError(
      'CONNECTOR_CONFLICT', 'The connector command conflicts with existing state.', false,
    );
  }
  return unavailableError();
}

function unavailableError(): ConnectorRepositoryError {
  return new ConnectorRepositoryError(
    'CONNECTOR_PERSISTENCE_UNAVAILABLE',
    'Connector persistence is unavailable.',
    true,
  );
}
