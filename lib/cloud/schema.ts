import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export type JsonPrimitive = boolean | number | string | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
    .defaultNow()
    .notNull(),
};

export const privateSchema = pgSchema('private');

export const actors = pgTable(
  'actors',
  {
    id: uuid('id').primaryKey(),
    authUserId: uuid('auth_user_id').notNull(),
    displayName: text('display_name'),
    ...timestamps,
  },
  (table) => [
    unique('actors_auth_user_id_unique').on(table.authUserId),
    unique('actors_id_auth_user_id_unique').on(table.id, table.authUserId),
    check('actors_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
  ],
).enableRLS();

export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid('id').primaryKey(),
    ownerActorId: uuid('owner_actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'restrict' }),
    kind: text('kind').default('personal').notNull(),
    name: text('name').notNull(),
    ...timestamps,
  },
  (table) => [
    unique('workspaces_id_owner_actor_id_unique').on(table.id, table.ownerActorId),
    check('workspaces_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check(
      'workspaces_kind_check',
      sql`${table.kind} in ('personal', 'organization')`,
    ),
    check('workspaces_name_length_check', sql`char_length(${table.name}) between 1 and 120`),
    index('workspaces_owner_actor_id_idx').on(table.ownerActorId, table.createdAt),
    uniqueIndex('workspaces_owner_personal_unique')
      .on(table.ownerActorId)
      .where(sql`${table.kind} = 'personal'`),
  ],
).enableRLS();

export const memberships = pgTable(
  'memberships',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    role: text('role').default('member').notNull(),
    status: text('status').default('active').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: 'memberships_workspace_id_actor_id_pk',
      columns: [table.workspaceId, table.actorId],
    }),
    check('memberships_role_check', sql`${table.role} in ('owner', 'admin', 'member')`),
    check(
      'memberships_status_check',
      sql`${table.status} in ('active', 'suspended', 'revoked')`,
    ),
    index('memberships_actor_status_workspace_idx').on(
      table.actorId,
      table.status,
      table.workspaceId,
    ),
  ],
).enableRLS();

export const credentials = privateSchema.table(
  'credentials',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    purpose: text('purpose').notNull(),
    provider: text('provider').notNull(),
    label: text('label').notNull(),
    status: text('status').default('active').notNull(),
    hint: text('hint'),
    scopes: jsonb('scopes').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    envelopeVersion: integer('envelope_version').notNull(),
    algorithm: text('algorithm').notNull(),
    keyVersion: text('key_version').notNull(),
    ciphertext: text('ciphertext').notNull(),
    dataNonce: text('data_nonce').notNull(),
    dataTag: text('data_tag').notNull(),
    wrappedKey: text('wrapped_key').notNull(),
    wrappingNonce: text('wrapping_nonce').notNull(),
    wrappingTag: text('wrapping_tag').notNull(),
    lastUsedAt: timestamp('last_used_at', {
      withTimezone: true,
      mode: 'string',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('credentials_workspace_id_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      name: 'credentials_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check(
      'credentials_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'credentials_purpose_check',
      sql`${table.purpose} in ('computer-provider-key', 'connector-api-key', 'model-provider-key', 'oauth-access-token', 'oauth-client-registration', 'oauth-refresh-token', 'search-provider-key', 'webhook-secret')`,
    ),
    check(
      'credentials_status_check',
      sql`${table.status} in ('active', 'revoked')`,
    ),
    check(
      'credentials_provider_length_check',
      sql`char_length(${table.provider}) between 1 and 80`,
    ),
    check(
      'credentials_label_length_check',
      sql`char_length(${table.label}) between 1 and 120`,
    ),
    check(
      'credentials_hint_length_check',
      sql`${table.hint} is null or char_length(${table.hint}) <= 32`,
    ),
    check(
      'credentials_scopes_array_check',
      sql`jsonb_typeof(${table.scopes}) = 'array'`,
    ),
    check(
      'credentials_scopes_size_check',
      sql`octet_length((${table.scopes})::text) <= 8192`,
    ),
    check(
      'credentials_envelope_version_check',
      sql`${table.envelopeVersion} > 0`,
    ),
    check(
      'credentials_algorithm_check',
      sql`${table.algorithm} = 'A256GCM'`,
    ),
    check(
      'credentials_key_version_length_check',
      sql`char_length(${table.keyVersion}) between 1 and 32`,
    ),
    check(
      'credentials_ciphertext_size_check',
      sql`octet_length(${table.ciphertext}) between 1 and 131072`,
    ),
    check(
      'credentials_envelope_component_size_check',
      sql`octet_length(${table.dataNonce}) between 1 and 64
        and octet_length(${table.dataTag}) between 1 and 64
        and octet_length(${table.wrappedKey}) between 1 and 128
        and octet_length(${table.wrappingNonce}) between 1 and 64
        and octet_length(${table.wrappingTag}) between 1 and 64`,
    ),
    check(
      'credentials_revocation_state_check',
      sql`(${table.status} = 'active' and ${table.revokedAt} is null)
        or (${table.status} = 'revoked' and ${table.revokedAt} is not null)`,
    ),
    index('credentials_workspace_status_updated_idx').on(
      table.workspaceId,
      table.status,
      table.updatedAt.desc(),
      table.id.desc(),
    ),
    index('credentials_workspace_provider_idx').on(
      table.workspaceId,
      table.purpose,
      table.provider,
      table.status,
    ),
    index('credentials_workspace_creator_idx').on(
      table.workspaceId,
      table.createdByActorId,
    ),
  ],
).enableRLS();

export const credentialAuditEvents = privateSchema.table(
  'credential_audit_events',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    credentialId: uuid('credential_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    purpose: text('purpose').notNull(),
    action: text('action').notNull(),
    outcome: text('outcome').notNull(),
    metadata: jsonb('metadata')
      .$type<JsonObject>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: 'credential_audit_workspace_credential_fk',
      columns: [table.workspaceId, table.credentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'credential_audit_workspace_actor_membership_fk',
      columns: [table.workspaceId, table.actorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check(
      'credential_audit_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'credential_audit_purpose_check',
      sql`${table.purpose} in ('computer-provider-key', 'connector-api-key', 'model-provider-key', 'oauth-access-token', 'oauth-client-registration', 'oauth-refresh-token', 'search-provider-key', 'webhook-secret')`,
    ),
    check(
      'credential_audit_action_check',
      sql`${table.action} in ('created', 'resolved', 'revoked', 'rotated')`,
    ),
    check(
      'credential_audit_outcome_check',
      sql`${table.outcome} in ('succeeded')`,
    ),
    check(
      'credential_audit_metadata_object_check',
      sql`jsonb_typeof(${table.metadata}) = 'object'`,
    ),
    check(
      'credential_audit_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 4096`,
    ),
    index('credential_audit_workspace_credential_idx').on(
      table.workspaceId,
      table.credentialId,
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index('credential_audit_workspace_occurred_idx').on(
      table.workspaceId,
      table.occurredAt.desc(),
      table.id.desc(),
    ),
    index('credential_audit_workspace_actor_idx').on(
      table.workspaceId,
      table.actorId,
      table.occurredAt.desc(),
    ),
  ],
).enableRLS();

export const chats = pgTable(
  'chats',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    parentChatId: uuid('parent_chat_id'),
    branchAtPosition: bigint('branch_at_position', { mode: 'bigint' }),
    title: text('title').default('New Chat').notNull(),
    modelId: text('model_id').notNull(),
    mode: text('mode').default('chat').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'string' }),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'string' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('chats_workspace_id_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      name: 'chats_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'chats_workspace_parent_chat_fk',
      columns: [table.workspaceId, table.parentChatId],
      foreignColumns: [table.workspaceId, table.id],
    }).onDelete('restrict'),
    check('chats_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check(
      'chats_mode_check',
      sql`${table.mode} in ('chat', 'search', 'research')`,
    ),
    check(
      'chats_branch_check',
      sql`(${table.parentChatId} is null and ${table.branchAtPosition} is null) or (${table.parentChatId} is not null and ${table.branchAtPosition} is not null and ${table.branchAtPosition} >= 0)`,
    ),
    check('chats_title_length_check', sql`char_length(${table.title}) between 1 and 200`),
    index('chats_workspace_updated_cursor_idx').on(
      table.workspaceId,
      table.updatedAt.desc(),
      table.id.desc(),
    ),
    index('chats_workspace_creator_idx').on(table.workspaceId, table.createdByActorId),
    index('chats_workspace_parent_idx').on(table.workspaceId, table.parentChatId),
  ],
).enableRLS();

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    chatId: uuid('chat_id').notNull(),
    authorActorId: uuid('author_actor_id'),
    position: bigint('position', { mode: 'bigint' }).notNull(),
    role: text('role').notNull(),
    status: text('status').default('accepted').notNull(),
    content: text('content').default('').notNull(),
    attachmentDescriptors: jsonb('attachment_descriptors')
      .$type<JsonObject[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    sourceDescriptors: jsonb('source_descriptors')
      .$type<JsonObject[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    modelId: text('model_id'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('messages_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('messages_workspace_chat_id_id_unique').on(
      table.workspaceId,
      table.chatId,
      table.id,
    ),
    unique('messages_workspace_chat_position_unique').on(
      table.workspaceId,
      table.chatId,
      table.position,
    ),
    foreignKey({
      name: 'messages_workspace_chat_fk',
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messages_workspace_author_membership_fk',
      columns: [table.workspaceId, table.authorActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check('messages_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check('messages_position_check', sql`${table.position} >= 0`),
    check(
      'messages_role_check',
      sql`${table.role} in ('user', 'assistant', 'system', 'tool')`,
    ),
    check(
      'messages_status_check',
      sql`${table.status} in ('accepted', 'streaming', 'completed', 'failed', 'cancelled')`,
    ),
    check(
      'messages_attachment_descriptors_array_check',
      sql`jsonb_typeof(${table.attachmentDescriptors}) = 'array'`,
    ),
    check(
      'messages_source_descriptors_array_check',
      sql`jsonb_typeof(${table.sourceDescriptors}) = 'array'`,
    ),
    check(
      'messages_model_id_length_check',
      sql`${table.modelId} is null or (char_length(${table.modelId}) between 1 and 200)`,
    ),
    index('messages_workspace_chat_position_idx').on(
      table.workspaceId,
      table.chatId,
      table.position,
    ),
    index('messages_workspace_author_idx').on(table.workspaceId, table.authorActorId),
  ],
).enableRLS();

export const generationRuns = pgTable(
  'generation_runs',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    chatId: uuid('chat_id').notNull(),
    initiatedByActorId: uuid('initiated_by_actor_id').notNull(),
    requestMessageId: uuid('request_message_id'),
    outputMessageId: uuid('output_message_id'),
    operationType: text('operation_type').notNull(),
    status: text('status').default('queued').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    provider: text('provider'),
    modelId: text('model_id'),
    credentialSource: text('credential_source').default('platform').notNull(),
    credentialId: uuid('credential_id'),
    workflowExecutionId: text('workflow_execution_id'),
    attempt: integer('attempt').default(0).notNull(),
    nextEventSequence: bigint('next_event_sequence', { mode: 'bigint' })
      .default(sql`0`)
      .notNull(),
    checkpoint: jsonb('checkpoint').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    usage: jsonb('usage').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    cancellationRequestedAt: timestamp('cancellation_requested_at', {
      withTimezone: true,
      mode: 'string',
    }),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }),
    terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('generation_runs_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('generation_runs_workspace_chat_id_id_unique').on(
      table.workspaceId,
      table.chatId,
      table.id,
    ),
    unique('generation_runs_idempotency_unique').on(
      table.workspaceId,
      table.initiatedByActorId,
      table.operationType,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'generation_runs_workspace_chat_fk',
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'generation_runs_workspace_initiator_membership_fk',
      columns: [table.workspaceId, table.initiatedByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'generation_runs_workspace_credential_fk',
      columns: [table.workspaceId, table.credentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    check(
      'generation_runs_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'generation_runs_operation_type_check',
      sql`${table.operationType} in ('chat', 'research', 'artifact', 'connector')`,
    ),
    check(
      'generation_runs_status_check',
      sql`${table.status} in ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'expired')`,
    ),
    check('generation_runs_attempt_check', sql`${table.attempt} >= 0`),
    check(
      'generation_runs_idempotency_key_length_check',
      sql`char_length(${table.idempotencyKey}) between 1 and 200`,
    ),
    check(
      'generation_runs_request_hash_length_check',
      sql`char_length(${table.requestHash}) between 1 and 128`,
    ),
    check(
      'generation_runs_provider_length_check',
      sql`${table.provider} is null or char_length(${table.provider}) between 1 and 120`,
    ),
    check(
      'generation_runs_model_id_length_check',
      sql`${table.modelId} is null or char_length(${table.modelId}) between 1 and 200`,
    ),
    check(
      'generation_runs_credential_source_check',
      sql`${table.credentialSource} in ('platform', 'byok')`,
    ),
    check(
      'generation_runs_credential_binding_check',
      sql`(${table.credentialSource} = 'platform' and ${table.credentialId} is null)
        or (${table.credentialSource} = 'byok' and ${table.credentialId} is not null)`,
    ),
    check(
      'generation_runs_checkpoint_size_check',
      sql`octet_length(${table.checkpoint}::text) <= 1048576`,
    ),
    check(
      'generation_runs_usage_size_check',
      sql`octet_length(${table.usage}::text) <= 65536`,
    ),
    check(
      'generation_runs_error_code_length_check',
      sql`${table.errorCode} is null or char_length(${table.errorCode}) between 1 and 120`,
    ),
    check(
      'generation_runs_error_message_length_check',
      sql`${table.errorMessage} is null or char_length(${table.errorMessage}) between 1 and 2000`,
    ),
    check(
      'generation_runs_next_event_sequence_check',
      sql`${table.nextEventSequence} >= 0`,
    ),
    check(
      'generation_runs_checkpoint_object_check',
      sql`jsonb_typeof(${table.checkpoint}) = 'object'`,
    ),
    check('generation_runs_usage_object_check', sql`jsonb_typeof(${table.usage}) = 'object'`),
    index('generation_runs_workspace_status_updated_idx').on(
      table.workspaceId,
      table.status,
      table.updatedAt,
    ),
    index('generation_runs_workspace_chat_created_idx').on(
      table.workspaceId,
      table.chatId,
      table.createdAt,
    ),
    index('generation_runs_workspace_request_message_idx').on(
      table.workspaceId,
      table.chatId,
      table.requestMessageId,
    ),
    index('generation_runs_workspace_output_message_idx').on(
      table.workspaceId,
      table.chatId,
      table.outputMessageId,
    ),
    index('generation_runs_workspace_credential_idx')
      .on(table.workspaceId, table.credentialId)
      .where(sql`${table.credentialId} is not null`),
  ],
).enableRLS();

export const artifacts = pgTable(
  'artifacts',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    chatId: uuid('chat_id').notNull(),
    ownerActorId: uuid('owner_actor_id').notNull(),
    sourceMessageId: uuid('source_message_id'),
    sourceRunId: uuid('source_run_id'),
    title: text('title').notNull(),
    kind: text('kind').notNull(),
    status: text('status').default('streaming').notNull(),
    currentVersion: integer('current_version'),
    metadata: jsonb('metadata').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    creationHash: text('creation_hash').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('artifacts_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('artifacts_workspace_chat_id_id_unique').on(
      table.workspaceId,
      table.chatId,
      table.id,
    ),
    unique('artifacts_owner_idempotency_unique').on(
      table.workspaceId,
      table.ownerActorId,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'artifacts_workspace_chat_fk',
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'artifacts_workspace_owner_membership_fk',
      columns: [table.workspaceId, table.ownerActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check('artifacts_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check(
      'artifacts_status_check',
      sql`${table.status} in ('streaming', 'complete', 'failed', 'cancelled')`,
    ),
    check('artifacts_title_length_check', sql`char_length(${table.title}) between 1 and 300`),
    check(
      'artifacts_idempotency_key_check',
      sql`${table.idempotencyKey} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check('artifacts_creation_hash_check', sql`${table.creationHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'artifacts_kind_check',
      sql`${table.kind} in ('deep-research-report', 'markdown-document')`,
    ),
    check('artifacts_metadata_object_check', sql`jsonb_typeof(${table.metadata}) = 'object'`),
    check(
      'artifacts_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 65536`,
    ),
    index('artifacts_workspace_chat_updated_idx')
      .on(table.workspaceId, table.chatId, table.updatedAt.desc(), table.id.desc())
      .where(sql`${table.deletedAt} is null`),
    index('artifacts_workspace_owner_idx').on(table.workspaceId, table.ownerActorId),
    index('artifacts_workspace_source_message_idx').on(
      table.workspaceId,
      table.chatId,
      table.sourceMessageId,
    ),
    index('artifacts_workspace_source_run_idx').on(
      table.workspaceId,
      table.chatId,
      table.sourceRunId,
    ),
    index('artifacts_current_version_idx').on(
      table.workspaceId,
      table.id,
      table.currentVersion,
    ),
  ],
).enableRLS();

export const chatSandboxes = pgTable(
  'chat_sandboxes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    machineId: text('machine_id').notNull(),
    template: text('template').default('agent-browser').notNull(),
    status: text('status').default('active').notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    ...timestamps,
  },
  (table) => [
    unique('chat_sandboxes_chat_id_unique').on(table.chatId),
    index('chat_sandboxes_workspace_status_idx').on(table.workspaceId, table.status),
    check('chat_sandboxes_status_check', sql`${table.status} in ('active', 'deleted')`),
    check('chat_sandboxes_machine_id_length_check', sql`char_length(${table.machineId}) between 1 and 200`),
  ],
).enableRLS();

/**
 * One chat background per person. The row owns the object key, which is what
 * lets a replacement delete the image it replaced in the same request, and what
 * every signed-in device reads so the same picture follows them across.
 */
export const actorAppearance = pgTable(
  'actor_appearance',
  {
    actorId: uuid('actor_id')
      .primaryKey()
      .references(() => actors.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    backgroundObjectKey: text('background_object_key'),
    backgroundObjectKeyLight: text('background_object_key_light'),
    backgroundMimeType: text('background_mime_type'),
    backgroundByteSize: integer('background_byte_size'),
    backgroundOpacityLight: integer('background_opacity_light'),
    backgroundOpacityDark: integer('background_opacity_dark'),
    backgroundUpdatedAt: timestamp('background_updated_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    check(
      'actor_appearance_background_check',
      sql`(${table.backgroundObjectKey} is null and ${table.backgroundMimeType} is null and ${table.backgroundByteSize} is null and ${table.backgroundUpdatedAt} is null) or (${table.backgroundObjectKey} is not null and ${table.backgroundMimeType} is not null and ${table.backgroundByteSize} is not null and ${table.backgroundUpdatedAt} is not null)`,
    ),
  ],
).enableRLS();

/**
 * The answer a turn has produced so far, written while it streams.
 *
 * Redis buffers are the fast path for reattaching and for recovering a turn
 * whose process died, but they are optional infrastructure and they can be
 * flushed. This row is the durable floor: one per chat with a turn in flight,
 * updated on a throttle while tokens arrive and removed when the turn settles.
 * A reader can tail it, and a sweep can persist what it holds without Redis.
 */
export const turnCheckpoints = pgTable(
  'turn_checkpoints',
  {
    chatId: uuid('chat_id')
      .primaryKey()
      .references(() => chats.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').notNull(),
    streamId: text('stream_id').notNull(),
    modelId: text('model_id'),
    content: text('content').default('').notNull(),
    ...timestamps,
  },
  (table) => [
    index('turn_checkpoints_updated_at_idx').on(table.updatedAt),
    check(
      'turn_checkpoints_content_size_check',
      sql`octet_length(${table.content}) <= 4194304`,
    ),
    check(
      'turn_checkpoints_stream_id_length_check',
      sql`char_length(${table.streamId}) between 1 and 200`,
    ),
  ],
).enableRLS();

export const artifactVersions = pgTable(
  'artifact_versions',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    artifactId: uuid('artifact_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    sourceRunId: uuid('source_run_id'),
    version: integer('version').notNull(),
    contentFormat: text('content_format').default('markdown').notNull(),
    content: text('content').notNull(),
    metadata: jsonb('metadata').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('artifact_versions_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('artifact_versions_workspace_artifact_version_unique').on(
      table.workspaceId,
      table.artifactId,
      table.version,
    ),
    unique('artifact_versions_creator_idempotency_unique').on(
      table.workspaceId,
      table.artifactId,
      table.createdByActorId,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'artifact_versions_workspace_artifact_fk',
      columns: [table.workspaceId, table.artifactId],
      foreignColumns: [artifacts.workspaceId, artifacts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'artifact_versions_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check(
      'artifact_versions_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check('artifact_versions_version_check', sql`${table.version} > 0`),
    check(
      'artifact_versions_idempotency_key_check',
      sql`${table.idempotencyKey} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check(
      'artifact_versions_request_hash_check',
      sql`${table.requestHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'artifact_versions_content_format_check',
      sql`char_length(${table.contentFormat}) between 1 and 64 and ${table.contentFormat} ~ '^[a-z][a-z0-9]*(?:[._+-][a-z0-9]+)*$'`,
    ),
    check(
      'artifact_versions_content_size_check',
      sql`octet_length(${table.content}) <= 4194304`,
    ),
    check(
      'artifact_versions_metadata_object_check',
      sql`jsonb_typeof(${table.metadata}) = 'object'`,
    ),
    check(
      'artifact_versions_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 65536`,
    ),
    index('artifact_versions_workspace_artifact_created_idx').on(
      table.workspaceId,
      table.artifactId,
      table.createdAt.desc(),
    ),
    index('artifact_versions_workspace_creator_idx').on(
      table.workspaceId,
      table.createdByActorId,
    ),
    index('artifact_versions_workspace_source_run_idx').on(
      table.workspaceId,
      table.sourceRunId,
    ),
  ],
).enableRLS();

export const fileObjects = pgTable(
  'file_objects',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    uploadedByActorId: uuid('uploaded_by_actor_id').notNull(),
    chatId: uuid('chat_id'),
    messageId: uuid('message_id'),
    purpose: text('purpose').notNull(),
    storageBucket: text('storage_bucket').notNull(),
    storageObjectKey: text('storage_object_key').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    declaredByteSize: bigint('declared_byte_size', { mode: 'number' }).notNull(),
    verifiedByteSize: bigint('verified_byte_size', { mode: 'number' }),
    checksumSha256: text('checksum_sha256'),
    status: text('status').default('pending').notNull(),
    metadata: jsonb('metadata').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
    readyAt: timestamp('ready_at', { withTimezone: true, mode: 'string' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('file_objects_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('file_objects_storage_location_unique').on(
      table.storageBucket,
      table.storageObjectKey,
    ),
    unique('file_objects_uploader_idempotency_unique').on(
      table.workspaceId,
      table.uploadedByActorId,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'file_objects_workspace_uploader_membership_fk',
      columns: [table.workspaceId, table.uploadedByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'file_objects_workspace_chat_fk',
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'file_objects_workspace_chat_message_fk',
      columns: [table.workspaceId, table.chatId, table.messageId],
      foreignColumns: [messages.workspaceId, messages.chatId, messages.id],
    }).onDelete('cascade'),
    check(
      'file_objects_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'file_objects_purpose_check',
      sql`${table.purpose} in ('artifact-export', 'chat-attachment', 'generated-file', 'library-document')`,
    ),
    check(
      'file_objects_chat_attachment_check',
      sql`${table.purpose} <> 'chat-attachment' or ${table.chatId} is not null`,
    ),
    check(
      'file_objects_message_chat_check',
      sql`${table.messageId} is null or ${table.chatId} is not null`,
    ),
    check(
      'file_objects_storage_bucket_check',
      sql`char_length(${table.storageBucket}) between 3 and 63 and ${table.storageBucket} ~ '^[a-z0-9][a-z0-9._-]*[a-z0-9]$'`,
    ),
    check(
      'file_objects_storage_key_check',
      sql`${table.storageObjectKey} = ${table.workspaceId}::text || '/' || ${table.id}::text`,
    ),
    check(
      'file_objects_filename_check',
      sql`char_length(${table.originalFilename}) between 1 and 255`,
    ),
    check(
      'file_objects_mime_type_check',
      sql`char_length(${table.mimeType}) between 3 and 255 and ${table.mimeType} ~* '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'`,
    ),
    check(
      'file_objects_declared_size_check',
      sql`${table.declaredByteSize} between 0 and 20971520`,
    ),
    check(
      'file_objects_verified_size_check',
      sql`${table.verifiedByteSize} is null or ${table.verifiedByteSize} between 0 and 20971520`,
    ),
    check(
      'file_objects_checksum_check',
      sql`${table.checksumSha256} is null or ${table.checksumSha256} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'file_objects_status_check',
      sql`${table.status} in ('pending', 'uploading', 'validating', 'ready', 'failed', 'rejected', 'expired', 'deleted')`,
    ),
    check(
      'file_objects_ready_state_check',
      sql`(${table.status} <> 'ready' or ${table.readyAt} is not null) and (${table.readyAt} is null or ${table.status} in ('ready', 'deleted'))`,
    ),
    check(
      'file_objects_ready_verification_check',
      sql`${table.status} <> 'ready' or (${table.verifiedByteSize} is not null and ${table.checksumSha256} is not null)`,
    ),
    check(
      'file_objects_deleted_state_check',
      sql`(${table.status} = 'deleted') = (${table.deletedAt} is not null)`,
    ),
    check(
      'file_objects_metadata_object_check',
      sql`jsonb_typeof(${table.metadata}) = 'object'`,
    ),
    check(
      'file_objects_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 32768`,
    ),
    check(
      'file_objects_idempotency_key_check',
      sql`${table.idempotencyKey} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check(
      'file_objects_request_hash_check',
      sql`${table.requestHash} ~ '^[0-9a-f]{64}$'`,
    ),
    index('file_objects_workspace_created_idx')
      .on(table.workspaceId, table.createdAt.desc(), table.id.desc())
      .where(sql`${table.deletedAt} is null`),
    index('file_objects_workspace_chat_created_idx')
      .on(table.workspaceId, table.chatId, table.createdAt.desc(), table.id.desc())
      .where(sql`${table.deletedAt} is null and ${table.chatId} is not null`),
    index('file_objects_workspace_uploader_idx').on(
      table.workspaceId,
      table.uploadedByActorId,
    ),
    index('file_objects_workspace_message_idx').on(
      table.workspaceId,
      table.chatId,
      table.messageId,
    ),
    index('file_objects_staging_expiry_idx')
      .on(table.expiresAt, table.id)
      .where(sql`${table.status} in ('pending', 'uploading', 'validating')`),
  ],
).enableRLS();

export const libraryEntries = pgTable(
  'library_entries',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    sourceType: text('source_type').notNull(),
    fileId: uuid('file_id'),
    artifactId: uuid('artifact_id'),
    displayName: text('display_name').notNull(),
    metadata: jsonb('metadata').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('library_entries_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('library_entries_creator_idempotency_unique').on(
      table.workspaceId,
      table.createdByActorId,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'library_entries_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_entries_workspace_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [fileObjects.workspaceId, fileObjects.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_entries_workspace_artifact_fk',
      columns: [table.workspaceId, table.artifactId],
      foreignColumns: [artifacts.workspaceId, artifacts.id],
    }).onDelete('restrict'),
    check(
      'library_entries_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'library_entries_source_check',
      sql`(${table.sourceType} = 'file' and ${table.fileId} is not null and ${table.artifactId} is null)
        or (${table.sourceType} = 'artifact' and ${table.artifactId} is not null and ${table.fileId} is null)`,
    ),
    check(
      'library_entries_display_name_check',
      sql`char_length(${table.displayName}) between 1 and 255`,
    ),
    check(
      'library_entries_metadata_object_check',
      sql`jsonb_typeof(${table.metadata}) = 'object'`,
    ),
    check(
      'library_entries_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 32768`,
    ),
    check(
      'library_entries_idempotency_key_check',
      sql`${table.idempotencyKey} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check(
      'library_entries_request_hash_check',
      sql`${table.requestHash} ~ '^[0-9a-f]{64}$'`,
    ),
    uniqueIndex('library_entries_workspace_file_active_unique')
      .on(table.workspaceId, table.fileId)
      .where(sql`${table.deletedAt} is null and ${table.fileId} is not null`),
    uniqueIndex('library_entries_workspace_artifact_active_unique')
      .on(table.workspaceId, table.artifactId)
      .where(sql`${table.deletedAt} is null and ${table.artifactId} is not null`),
    index('library_entries_workspace_updated_idx')
      .on(table.workspaceId, table.updatedAt.desc(), table.id.desc())
      .where(sql`${table.deletedAt} is null`),
    index('library_entries_workspace_type_updated_idx')
      .on(table.workspaceId, table.sourceType, table.updatedAt.desc(), table.id.desc())
      .where(sql`${table.deletedAt} is null`),
    index('library_entries_workspace_creator_idx').on(
      table.workspaceId,
      table.createdByActorId,
    ),
    index('library_entries_workspace_file_idx').on(
      table.workspaceId,
      table.fileId,
    ),
    index('library_entries_workspace_artifact_idx').on(
      table.workspaceId,
      table.artifactId,
    ),
  ],
).enableRLS();

export const fileObjectCleanupJobs = pgTable(
  'file_object_cleanup_jobs',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    fileId: uuid('file_id'),
    storageBucket: text('storage_bucket').notNull(),
    storageObjectKey: text('storage_object_key').notNull(),
    reason: text('reason').notNull(),
    status: text('status').default('pending').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'string',
    }).defaultNow().notNull(),
    leaseToken: uuid('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lastErrorCode: text('last_error_code'),
    completedAt: timestamp('completed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    primaryKey({
      name: 'file_object_cleanup_jobs_pkey',
      columns: [table.storageBucket, table.storageObjectKey],
    }),
    unique('file_object_cleanup_jobs_workspace_file_unique').on(
      table.workspaceId,
      table.fileId,
    ),
    foreignKey({
      name: 'file_object_cleanup_jobs_workspace_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [fileObjects.workspaceId, fileObjects.id],
    }).onDelete('cascade'),
    check(
      'file_object_cleanup_jobs_bucket_check',
      sql`${table.storageBucket} = 'private-files'`,
    ),
    check(
      'file_object_cleanup_jobs_key_check',
      sql`${table.storageObjectKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' and split_part(${table.storageObjectKey}, '/', 1) = ${table.workspaceId}::text and (${table.fileId} is null or split_part(${table.storageObjectKey}, '/', 2) = ${table.fileId}::text)`,
    ),
    check(
      'file_object_cleanup_jobs_reason_check',
      sql`${table.reason} in ('explicit_delete', 'chat_delete', 'library_release', 'staging_expired', 'validation_failed', 'orphaned_object')`,
    ),
    check(
      'file_object_cleanup_jobs_status_check',
      sql`${table.status} in ('pending', 'processing', 'retry_wait', 'completed')`,
    ),
    check(
      'file_object_cleanup_jobs_attempts_check',
      sql`${table.attempts} >= 0`,
    ),
    check(
      'file_object_cleanup_jobs_lease_check',
      sql`(${table.status} = 'processing') = (${table.leaseToken} is not null and ${table.leaseExpiresAt} is not null)`,
    ),
    check(
      'file_object_cleanup_jobs_completion_check',
      sql`(${table.status} = 'completed') = (${table.completedAt} is not null)`,
    ),
    check(
      'file_object_cleanup_jobs_error_check',
      sql`${table.lastErrorCode} is null or ${table.lastErrorCode} ~ '^[A-Z0-9_]{1,64}$'`,
    ),
    index('file_object_cleanup_jobs_claim_idx')
      .on(table.availableAt, table.updatedAt)
      .where(sql`${table.status} in ('pending', 'retry_wait')`),
    index('file_object_cleanup_jobs_lease_idx')
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'processing'`),
    index('file_object_cleanup_jobs_workspace_status_idx').on(
      table.workspaceId,
      table.status,
      table.updatedAt,
    ),
  ],
).enableRLS();

export const connectorCatalog = pgTable(
  'connector_catalog',
  {
    id: text('id').primaryKey(),
    ownerWorkspaceId: uuid('owner_workspace_id'),
    createdByActorId: uuid('created_by_actor_id'),
    displayName: text('display_name').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    authType: text('auth_type').notNull(),
    defaultEndpointUrl: text('default_endpoint_url').notNull(),
    allowedCapabilities: jsonb('allowed_capabilities')
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    defaultScopes: jsonb('default_scopes')
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    configVersion: integer('config_version').default(1).notNull(),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      name: 'connector_catalog_owner_membership_fk',
      columns: [table.ownerWorkspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check(
      'connector_catalog_owner_pair_check',
      sql`(${table.ownerWorkspaceId} is null and ${table.createdByActorId} is null) or (${table.ownerWorkspaceId} is not null and ${table.createdByActorId} is not null)`,
    ),
    check(
      'connector_catalog_id_check',
      sql`char_length(${table.id}) between 2 and 64 and ${table.id} ~ '^[a-z0-9][a-z0-9_-]*$'`,
    ),
    check(
      'connector_catalog_display_name_check',
      sql`char_length(${table.displayName}) between 1 and 120`,
    ),
    check(
      'connector_catalog_description_check',
      sql`char_length(${table.description}) between 1 and 500`,
    ),
    check(
      'connector_catalog_category_check',
      sql`char_length(${table.category}) between 1 and 64 and ${table.category} ~ '^[a-z][a-z0-9-]*$'`,
    ),
    check(
      'connector_catalog_auth_type_check',
      sql`${table.authType} in ('api-key', 'none', 'oauth')`,
    ),
    check(
      'connector_catalog_endpoint_check',
      sql`char_length(${table.defaultEndpointUrl}) between 9 and 2048 and ${table.defaultEndpointUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check(
      'connector_catalog_capabilities_check',
      sql`jsonb_typeof(${table.allowedCapabilities}) = 'array' and jsonb_array_length(${table.allowedCapabilities}) <= 50 and octet_length((${table.allowedCapabilities})::text) <= 8192`,
    ),
    check(
      'connector_catalog_scopes_check',
      sql`jsonb_typeof(${table.defaultScopes}) = 'array' and jsonb_array_length(${table.defaultScopes}) <= 50 and octet_length((${table.defaultScopes})::text) <= 8192`,
    ),
    check('connector_catalog_config_version_check', sql`${table.configVersion} > 0`),
    index('connector_catalog_enabled_id_idx')
      .on(table.enabled, table.id)
      .where(sql`${table.enabled} = true`),
    index('connector_catalog_owner_id_idx')
      .on(table.ownerWorkspaceId, table.id)
      .where(sql`${table.ownerWorkspaceId} is not null`),
    index('connector_catalog_owner_membership_idx')
      .on(table.ownerWorkspaceId, table.createdByActorId)
      .where(sql`${table.ownerWorkspaceId} is not null`),
  ],
).enableRLS();

export const connectorInstallations = pgTable(
  'connector_installations',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    catalogId: text('catalog_id').notNull(),
    credentialId: uuid('credential_id'),
    status: text('status').default('pending').notNull(),
    authType: text('auth_type').notNull(),
    endpointUrl: text('endpoint_url').notNull(),
    catalogConfigVersion: integer('catalog_config_version').notNull(),
    selectedCapabilities: jsonb('selected_capabilities')
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    configuration: jsonb('configuration')
      .$type<JsonObject>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    revision: integer('revision').default(1).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    lastHealthCheckAt: timestamp('last_health_check_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lastToolSyncAt: timestamp('last_tool_sync_at', {
      withTimezone: true,
      mode: 'string',
    }),
    failureCode: text('failure_code'),
    failureSummary: text('failure_summary'),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    ...timestamps,
  },
  (table) => [
    unique('connector_installations_workspace_id_id_unique').on(
      table.workspaceId,
      table.id,
    ),
    unique('connector_installations_actor_idempotency_unique').on(
      table.workspaceId,
      table.createdByActorId,
      table.idempotencyKey,
    ),
    foreignKey({
      name: 'connector_installations_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'connector_installations_catalog_fk',
      columns: [table.catalogId],
      foreignColumns: [connectorCatalog.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'connector_installations_workspace_credential_fk',
      columns: [table.workspaceId, table.credentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    check(
      'connector_installations_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'connector_installations_status_check',
      sql`${table.status} in ('pending', 'authorizing', 'active', 'degraded', 'reauth_required', 'disabled', 'revoking', 'revoked', 'failed')`,
    ),
    check(
      'connector_installations_auth_type_check',
      sql`${table.authType} in ('api-key', 'none', 'oauth')`,
    ),
    check(
      'connector_installations_credential_check',
      sql`${table.credentialId} is null or ${table.authType} in ('api-key', 'oauth')`,
    ),
    check(
      'connector_installations_endpoint_check',
      sql`char_length(${table.endpointUrl}) between 9 and 2048 and ${table.endpointUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check(
      'connector_installations_catalog_version_check',
      sql`${table.catalogConfigVersion} > 0`,
    ),
    check(
      'connector_installations_capabilities_check',
      sql`jsonb_typeof(${table.selectedCapabilities}) = 'array' and jsonb_array_length(${table.selectedCapabilities}) <= 50 and octet_length((${table.selectedCapabilities})::text) <= 8192`,
    ),
    check(
      'connector_installations_configuration_check',
      sql`jsonb_typeof(${table.configuration}) = 'object' and octet_length((${table.configuration})::text) <= 16384`,
    ),
    check(
      'connector_installations_configuration_no_secrets_check',
      sql`private.connector_configuration_is_safe(${table.configuration})`,
    ),
    check('connector_installations_revision_check', sql`${table.revision} > 0`),
    check(
      'connector_installations_idempotency_key_check',
      sql`${table.idempotencyKey} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check(
      'connector_installations_request_hash_check',
      sql`${table.requestHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'connector_installations_failure_code_check',
      sql`${table.failureCode} is null or char_length(${table.failureCode}) between 1 and 80`,
    ),
    check(
      'connector_installations_failure_summary_check',
      sql`${table.failureSummary} is null or char_length(${table.failureSummary}) between 1 and 500`,
    ),
    check(
      'connector_installations_revoked_state_check',
      sql`(${table.status} = 'revoked') = (${table.revokedAt} is not null)`,
    ),
    uniqueIndex('connector_installations_workspace_catalog_active_unique')
      .on(table.workspaceId, table.catalogId)
      .where(sql`${table.status} <> 'revoked'`),
    index('connector_installations_workspace_updated_idx')
      .on(table.workspaceId, table.updatedAt.desc(), table.id.desc())
      .where(sql`${table.status} <> 'revoked'`),
    index('connector_installations_workspace_creator_idx').on(
      table.workspaceId,
      table.createdByActorId,
    ),
    index('connector_installations_catalog_idx').on(table.catalogId),
    index('connector_installations_workspace_credential_idx')
      .on(table.workspaceId, table.credentialId)
      .where(sql`${table.credentialId} is not null`),
  ],
).enableRLS();

export const connectorTools = pgTable(
  'connector_tools',
  {
    workspaceId: uuid('workspace_id').notNull(),
    installationId: uuid('installation_id').notNull(),
    name: text('name').notNull(),
    title: text('title'),
    description: text('description').notNull(),
    inputSchema: jsonb('input_schema').$type<JsonObject>().notNull(),
    outputSchema: jsonb('output_schema').$type<JsonObject>(),
    annotations: jsonb('annotations')
      .$type<JsonObject>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    schemaHash: text('schema_hash').notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    discoveredAt: timestamp('discovered_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({
      name: 'connector_tools_pkey',
      columns: [table.workspaceId, table.installationId, table.name],
    }),
    foreignKey({
      name: 'connector_tools_installation_fk',
      columns: [table.workspaceId, table.installationId],
      foreignColumns: [connectorInstallations.workspaceId, connectorInstallations.id],
    }).onDelete('cascade'),
    check(
      'connector_tools_name_check',
      sql`char_length(${table.name}) between 1 and 128 and ${table.name} ~ '^[A-Za-z0-9_.-]+$'`,
    ),
    check(
      'connector_tools_title_check',
      sql`${table.title} is null or char_length(${table.title}) between 1 and 200`,
    ),
    check(
      'connector_tools_description_check',
      sql`char_length(${table.description}) <= 2000`,
    ),
    check(
      'connector_tools_input_schema_check',
      sql`jsonb_typeof(${table.inputSchema}) = 'object' and ${table.inputSchema}->>'type' = 'object' and octet_length((${table.inputSchema})::text) <= 32768`,
    ),
    check(
      'connector_tools_output_schema_check',
      sql`${table.outputSchema} is null or (jsonb_typeof(${table.outputSchema}) = 'object' and octet_length((${table.outputSchema})::text) <= 32768)`,
    ),
    check(
      'connector_tools_annotations_check',
      sql`jsonb_typeof(${table.annotations}) = 'object' and octet_length((${table.annotations})::text) <= 4096`,
    ),
    check(
      'connector_tools_schema_hash_check',
      sql`${table.schemaHash} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
).enableRLS();

export const connectorOauthTransactions = privateSchema.table(
  'connector_oauth_transactions',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    installationId: uuid('installation_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    stateHash: text('state_hash').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    authorizationServer: text('authorization_server').notNull(),
    authorizationEndpoint: text('authorization_endpoint').notNull(),
    tokenEndpoint: text('token_endpoint').notNull(),
    resource: text('resource').notNull(),
    clientId: text('client_id').notNull(),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method').notNull(),
    scopes: text('scopes').array().default(sql`ARRAY[]::text[]`).notNull(),
    registrationClientUri: text('registration_client_uri'),
    envelopeVersion: integer('envelope_version').notNull(),
    algorithm: text('algorithm').notNull(),
    keyVersion: text('key_version').notNull(),
    ciphertext: text('ciphertext').notNull(),
    dataNonce: text('data_nonce').notNull(),
    dataTag: text('data_tag').notNull(),
    wrappedKey: text('wrapped_key').notNull(),
    wrappingNonce: text('wrapping_nonce').notNull(),
    wrappingTag: text('wrapping_tag').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true, mode: 'string' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    failedAt: timestamp('failed_at', { withTimezone: true, mode: 'string' }),
    failureCode: text('failure_code'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('connector_oauth_transactions_state_hash_unique').on(table.stateHash),
    foreignKey({
      name: 'connector_oauth_transactions_workspace_actor_fk',
      columns: [table.workspaceId, table.actorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'connector_oauth_transactions_workspace_installation_fk',
      columns: [table.workspaceId, table.installationId],
      foreignColumns: [connectorInstallations.workspaceId, connectorInstallations.id],
    }).onDelete('cascade'),
    check(
      'connector_oauth_transactions_id_uuid_v7_check',
      sql`substring(${table.id}::text from 15 for 1) = '7'`,
    ),
    check(
      'connector_oauth_transactions_state_hash_check',
      sql`${table.stateHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'connector_oauth_transactions_redirect_check',
      sql`char_length(${table.redirectUri}) between 1 and 2048 and (
        ${table.redirectUri} ~ '^https://[^/?#[:space:]]+(?::[0-9]{1,5})?/auth/connectors/callback$'
        or ${table.redirectUri} ~ '^http://(localhost|127\\.0\\.0\\.1|\\[::1\\])(?::[0-9]{1,5})?/auth/connectors/callback$'
      )`,
    ),
    check(
      'connector_oauth_transactions_envelope_check',
      sql`${table.envelopeVersion} = 1 and ${table.algorithm} = 'A256GCM'
        and char_length(${table.keyVersion}) between 1 and 32
        and octet_length(${table.ciphertext}) between 1 and 65536
        and octet_length(${table.dataNonce}) between 1 and 64
        and octet_length(${table.dataTag}) between 1 and 64
        and octet_length(${table.wrappedKey}) between 1 and 128
        and octet_length(${table.wrappingNonce}) between 1 and 64
        and octet_length(${table.wrappingTag}) between 1 and 64`,
    ),
    check(
      'connector_oauth_transactions_provider_metadata_check',
      sql`char_length(${table.authorizationServer}) between 1 and 2048
        and char_length(${table.authorizationEndpoint}) between 1 and 2048
        and char_length(${table.tokenEndpoint}) between 1 and 2048
        and char_length(${table.resource}) between 1 and 2048
        and char_length(${table.clientId}) between 1 and 1024
        and ${table.tokenEndpointAuthMethod} in ('none', 'client_secret_basic', 'client_secret_post')
        and cardinality(${table.scopes}) <= 64
        and octet_length(array_to_string(${table.scopes}, ' ')) <= 10303
        and (${table.registrationClientUri} is null or char_length(${table.registrationClientUri}) between 1 and 2048)`,
    ),
    check(
      'connector_oauth_transactions_completion_state_check',
      sql`not (${table.completedAt} is not null and ${table.failedAt} is not null)
        and (${table.failureCode} is null) = (${table.failedAt} is null)
        and (${table.failureCode} is null or char_length(${table.failureCode}) between 1 and 80)`,
    ),
    check(
      'connector_oauth_transactions_expiry_check',
      sql`${table.expiresAt} > ${table.createdAt}
        and ${table.expiresAt} <= ${table.createdAt} + interval '15 minutes'`,
    ),
    uniqueIndex('connector_oauth_transactions_open_installation_unique')
      .on(table.workspaceId, table.installationId)
      .where(sql`${table.consumedAt} is null`),
    index('connector_oauth_transactions_open_expiry_idx')
      .on(table.expiresAt)
      .where(sql`${table.consumedAt} is null`),
    index('connector_oauth_transactions_session_idx').on(table.sessionId),
    index('connector_oauth_transactions_workspace_actor_idx').on(
      table.workspaceId,
      table.actorId,
    ),
    index('connector_oauth_transactions_workspace_installation_idx').on(
      table.workspaceId,
      table.installationId,
    ),
  ],
).enableRLS();

export const connectorOauthBindings = privateSchema.table(
  'connector_oauth_bindings',
  {
    workspaceId: uuid('workspace_id').notNull(),
    installationId: uuid('installation_id').notNull(),
    accessCredentialId: uuid('access_credential_id').notNull(),
    refreshCredentialId: uuid('refresh_credential_id'),
    clientCredentialId: uuid('client_credential_id'),
    authorizationServer: text('authorization_server').notNull(),
    tokenEndpoint: text('token_endpoint').notNull(),
    clientId: text('client_id').notNull(),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method').notNull(),
    resource: text('resource').notNull(),
    grantedScopes: text('granted_scopes').array().default(sql`ARRAY[]::text[]`).notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
      mode: 'string',
    }),
    registrationClientUri: text('registration_client_uri'),
    revision: integer('revision').default(1).notNull(),
    refreshLeaseToken: uuid('refresh_lease_token'),
    refreshLeaseExpiresAt: timestamp('refresh_lease_expires_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lastRefreshAt: timestamp('last_refresh_at', {
      withTimezone: true,
      mode: 'string',
    }),
    refreshFailureCount: integer('refresh_failure_count').default(0).notNull(),
    refreshFailureCode: text('refresh_failure_code'),
    ...timestamps,
  },
  (table) => [
    primaryKey({
      name: 'connector_oauth_bindings_pkey',
      columns: [table.workspaceId, table.installationId],
    }),
    foreignKey({
      name: 'connector_oauth_bindings_installation_fk',
      columns: [table.workspaceId, table.installationId],
      foreignColumns: [connectorInstallations.workspaceId, connectorInstallations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'connector_oauth_bindings_access_credential_fk',
      columns: [table.workspaceId, table.accessCredentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'connector_oauth_bindings_refresh_credential_fk',
      columns: [table.workspaceId, table.refreshCredentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'connector_oauth_bindings_client_credential_fk',
      columns: [table.workspaceId, table.clientCredentialId],
      foreignColumns: [credentials.workspaceId, credentials.id],
    }).onDelete('restrict'),
    check(
      'connector_oauth_bindings_metadata_check',
      sql`char_length(${table.authorizationServer}) between 1 and 2048
        and char_length(${table.tokenEndpoint}) between 1 and 2048
        and char_length(${table.clientId}) between 1 and 1024
        and ${table.tokenEndpointAuthMethod} in ('none', 'client_secret_basic', 'client_secret_post')
        and char_length(${table.resource}) between 1 and 2048
        and cardinality(${table.grantedScopes}) <= 64
        and octet_length(array_to_string(${table.grantedScopes}, ' ')) <= 10303
        and (${table.registrationClientUri} is null or char_length(${table.registrationClientUri}) between 1 and 2048)`,
    ),
    check(
      'connector_oauth_bindings_revision_check',
      sql`${table.revision} > 0`,
    ),
    check(
      'connector_oauth_bindings_refresh_lease_check',
      sql`(${table.refreshLeaseToken} is null) = (${table.refreshLeaseExpiresAt} is null)
        and (${table.refreshLeaseToken} is null or substring(${table.refreshLeaseToken}::text from 15 for 1) = '7')`,
    ),
    check(
      'connector_oauth_bindings_refresh_failure_check',
      sql`${table.refreshFailureCount} >= 0
        and (${table.refreshFailureCode} is null or char_length(${table.refreshFailureCode}) between 1 and 80)`,
    ),
    index('connector_oauth_bindings_refresh_credential_idx')
      .on(table.workspaceId, table.refreshCredentialId)
      .where(sql`${table.refreshCredentialId} is not null`),
    index('connector_oauth_bindings_access_credential_idx')
      .on(table.workspaceId, table.accessCredentialId),
    index('connector_oauth_bindings_client_credential_idx')
      .on(table.workspaceId, table.clientCredentialId)
      .where(sql`${table.clientCredentialId} is not null`),
  ],
).enableRLS();

export const rateLimitCounters = pgTable(
  'rate_limit_counters',
  {
    bucketKey: text('bucket_key').notNull(),
    workspaceId: uuid('workspace_id').notNull(),
    windowStart: timestamp('window_start', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    hitCount: integer('hit_count').default(1).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: 'rate_limit_counters_pkey',
      columns: [table.bucketKey, table.workspaceId, table.windowStart],
    }),
    foreignKey({
      name: 'rate_limit_counters_workspace_fk',
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete('cascade'),
    check(
      'rate_limit_counters_bucket_key_check',
      sql`char_length(${table.bucketKey}) between 3 and 240`,
    ),
    check('rate_limit_counters_hit_count_check', sql`${table.hitCount} > 0`),
    index('rate_limit_counters_workspace_window_idx').on(
      table.workspaceId,
      table.windowStart,
    ),
  ],
).enableRLS();

export const securityAuditLogs = pgTable(
  'security_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    actorId: uuid('actor_id'),
    eventType: text('event_type').notNull(),
    targetResource: text('target_resource'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: 'security_audit_logs_workspace_fk',
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'security_audit_logs_actor_membership_fk',
      columns: [table.workspaceId, table.actorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check(
      'security_audit_logs_event_type_check',
      sql`char_length(${table.eventType}) between 3 and 120`,
    ),
    check(
      'security_audit_logs_target_resource_check',
      sql`${table.targetResource} is null or char_length(${table.targetResource}) <= 500`,
    ),
    check(
      'security_audit_logs_ip_address_check',
      sql`${table.ipAddress} is null or char_length(${table.ipAddress}) <= 64`,
    ),
    check(
      'security_audit_logs_user_agent_check',
      sql`${table.userAgent} is null or char_length(${table.userAgent}) <= 512`,
    ),
    check(
      'security_audit_logs_metadata_object_check',
      sql`jsonb_typeof(${table.metadata}) = 'object'`,
    ),
    check(
      'security_audit_logs_metadata_size_check',
      sql`octet_length((${table.metadata})::text) <= 32768`,
    ),
    index('security_audit_logs_workspace_created_idx').on(
      table.workspaceId,
      table.createdAt.desc(),
    ),
    index('security_audit_logs_workspace_actor_idx')
      .on(table.workspaceId, table.actorId)
      .where(sql`${table.actorId} is not null`),
  ],
).enableRLS();

export const runEvents = pgTable(
  'run_events',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    runId: uuid('run_id').notNull(),
    sequence: bigint('sequence', { mode: 'bigint' }).notNull(),
    type: text('type').notNull(),
    schemaVersion: integer('schema_version').default(1).notNull(),
    producer: text('producer').notNull(),
    producerEventId: text('producer_event_id'),
    commandHash: text('command_hash'),
    attempt: integer('attempt').default(1).notNull(),
    traceId: uuid('trace_id'),
    payload: jsonb('payload').$type<JsonObject>().default(sql`'{}'::jsonb`).notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('run_events_workspace_run_sequence_unique').on(
      table.workspaceId,
      table.runId,
      table.sequence,
    ),
    foreignKey({
      name: 'run_events_workspace_run_fk',
      columns: [table.workspaceId, table.runId],
      foreignColumns: [generationRuns.workspaceId, generationRuns.id],
    }).onDelete('cascade'),
    check('run_events_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check('run_events_sequence_check', sql`${table.sequence} > 0`),
    check('run_events_schema_version_check', sql`${table.schemaVersion} > 0`),
    check('run_events_attempt_check', sql`${table.attempt} > 0`),
    check(
      'run_events_command_hash_check',
      sql`${table.commandHash} is null or ${table.commandHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check('run_events_type_length_check', sql`char_length(${table.type}) between 3 and 120`),
    check(
      'run_events_producer_length_check',
      sql`char_length(${table.producer}) between 1 and 120`,
    ),
    check(
      'run_events_producer_event_id_length_check',
      sql`${table.producerEventId} is null or char_length(${table.producerEventId}) between 1 and 200`,
    ),
    check('run_events_payload_object_check', sql`jsonb_typeof(${table.payload}) = 'object'`),
    check(
      'run_events_payload_size_check',
      sql`octet_length((${table.payload})::text) <= 32768`,
    ),
    index('run_events_workspace_run_replay_idx').on(
      table.workspaceId,
      table.runId,
      table.sequence,
    ),
    index('run_events_workspace_occurred_idx').on(
      table.workspaceId,
      table.occurredAt,
    ),
    uniqueIndex('run_events_producer_event_id_idx')
      .on(table.workspaceId, table.runId, table.producer, table.producerEventId)
      .where(sql`${table.producerEventId} is not null`),
  ],
).enableRLS();

export const chatShares = pgTable(
  'chat_shares',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    chatId: uuid('chat_id').notNull(),
    createdByActorId: uuid('created_by_actor_id').notNull(),
    token: text('token').notNull(),
    snapshot: jsonb('snapshot').$type<JsonObject>().notNull(),
    snapshotVersion: integer('snapshot_version').default(1).notNull(),
    messageIds: uuid('message_ids').array().default(sql`'{}'::uuid[]`).notNull(),
    messageCount: integer('message_count').notNull(),
    viewCount: bigint('view_count', { mode: 'number' }).default(0).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    snapshotUpdatedAt: timestamp('snapshot_updated_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true, mode: 'string' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    foreignKey({
      name: 'chat_shares_workspace_chat_fk',
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'chat_shares_workspace_creator_membership_fk',
      columns: [table.workspaceId, table.createdByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    check('chat_shares_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    check('chat_shares_token_format_check', sql`${table.token} ~ '^[A-Za-z0-9_-]{22,128}$'`),
    check('chat_shares_snapshot_object_check', sql`jsonb_typeof(${table.snapshot}) = 'object'`),
    check('chat_shares_snapshot_version_check', sql`${table.snapshotVersion} >= 1`),
    check('chat_shares_message_count_check', sql`${table.messageCount} >= 0`),
    check('chat_shares_view_count_check', sql`${table.viewCount} >= 0`),
    uniqueIndex('chat_shares_token_unique_idx').on(table.token),
    uniqueIndex('chat_shares_live_per_chat_idx')
      .on(table.workspaceId, table.chatId)
      .where(sql`${table.revokedAt} is null`),
    index('chat_shares_chat_published_idx').on(table.chatId, table.publishedAt.desc()),
  ],
).enableRLS();

export const chatForks = pgTable(
  'chat_forks',
  {
    id: uuid('id').primaryKey(),
    forkWorkspaceId: uuid('fork_workspace_id').notNull(),
    forkChatId: uuid('fork_chat_id').notNull(),
    forkedByActorId: uuid('forked_by_actor_id').notNull(),
    sourceShareId: uuid('source_share_id'),
    sourceChatId: uuid('source_chat_id').notNull(),
    sourceWorkspaceId: uuid('source_workspace_id').notNull(),
    forkedAt: timestamp('forked_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: 'chat_forks_fork_chat_fk',
      columns: [table.forkWorkspaceId, table.forkChatId],
      foreignColumns: [chats.workspaceId, chats.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'chat_forks_fork_actor_membership_fk',
      columns: [table.forkWorkspaceId, table.forkedByActorId],
      foreignColumns: [memberships.workspaceId, memberships.actorId],
    }).onDelete('restrict'),
    unique('chat_forks_workspace_chat_unique').on(table.forkWorkspaceId, table.forkChatId),
    unique('chat_forks_one_per_reader_unique').on(
      table.forkWorkspaceId,
      table.forkedByActorId,
      table.sourceShareId,
    ),
    check('chat_forks_id_uuid_v7_check', sql`substring(${table.id}::text from 15 for 1) = '7'`),
    index('chat_forks_source_chat_idx').on(table.sourceChatId),
  ],
).enableRLS();
