// Synchronized with Supabase project jvdauodyhooqffvcdwna after migration
// Synchronized through the chat sharing migration.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type TableDefinition<Row, RequiredOnInsert extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, RequiredOnInsert>;
  Update: Partial<Row>;
  Relationships: [];
};

type ChatShareRow = {
  id: string;
  workspace_id: string;
  chat_id: string;
  created_by_actor_id: string;
  token: string;
  snapshot: Json;
  snapshot_version: number;
  message_ids: string[];
  message_count: number;
  view_count: number;
  published_at: string;
  snapshot_updated_at: string;
  last_viewed_at: string | null;
  revoked_at: string | null;
};

type ChatForkRow = {
  id: string;
  fork_workspace_id: string;
  fork_chat_id: string;
  forked_by_actor_id: string;
  source_share_id: string | null;
  source_chat_id: string;
  source_workspace_id: string;
  forked_at: string;
};

type TurnCheckpointRow = {
  actor_id: string;
  chat_id: string;
  content: string;
  created_at: string;
  model_id: string | null;
  stream_id: string;
  updated_at: string;
  workspace_id: string;
};

type ChatSandboxRow = {
  chat_id: string;
  created_at: string;
  created_by_actor_id: string;
  id: string;
  last_used_at: string;
  machine_id: string;
  status: string;
  template: string;
  updated_at: string;
  workspace_id: string;
};

type ActorRow = {
  auth_user_id: string;
  created_at: string;
  display_name: string | null;
  id: string;
  updated_at: string;
};

type WorkspaceRow = {
  created_at: string;
  id: string;
  kind: string;
  name: string;
  owner_actor_id: string;
  updated_at: string;
};

type MembershipRow = {
  actor_id: string;
  joined_at: string;
  role: string;
  status: string;
  updated_at: string;
  workspace_id: string;
};

type ChatRow = {
  archived_at: string | null;
  branch_at_position: number | null;
  created_at: string;
  created_by_actor_id: string;
  deleted_at: string | null;
  id: string;
  mode: string;
  model_id: string;
  parent_chat_id: string | null;
  title: string;
  updated_at: string;
  workspace_id: string;
};

type MessageRow = {
  attachment_descriptors: Json;
  author_actor_id: string | null;
  chat_id: string;
  completed_at: string | null;
  content: string;
  created_at: string;
  error_code: string | null;
  error_message: string | null;
  id: string;
  model_id: string | null;
  position: number;
  role: string;
  source_descriptors: Json;
  status: string;
  updated_at: string;
  workspace_id: string;
};

type GenerationRunRow = {
  attempt: number;
  cancellation_requested_at: string | null;
  chat_id: string;
  checkpoint: Json;
  credential_id: string | null;
  credential_source: string;
  created_at: string;
  error_code: string | null;
  error_message: string | null;
  id: string;
  idempotency_key: string;
  initiated_by_actor_id: string;
  model_id: string | null;
  next_event_sequence: number;
  operation_type: string;
  output_message_id: string | null;
  provider: string | null;
  request_hash: string;
  request_message_id: string | null;
  started_at: string | null;
  status: string;
  terminal_at: string | null;
  updated_at: string;
  usage: Json;
  workflow_execution_id: string | null;
  workspace_id: string;
};

type ArtifactRow = {
  chat_id: string;
  creation_hash: string;
  created_at: string;
  current_version: number | null;
  deleted_at: string | null;
  id: string;
  idempotency_key: string;
  kind: string;
  metadata: Json;
  owner_actor_id: string;
  source_message_id: string | null;
  source_run_id: string | null;
  status: string;
  title: string;
  updated_at: string;
  workspace_id: string;
};

type ArtifactVersionRow = {
  artifact_id: string;
  content: string;
  content_format: string;
  created_at: string;
  created_by_actor_id: string;
  id: string;
  idempotency_key: string;
  metadata: Json;
  request_hash: string;
  source_run_id: string | null;
  version: number;
  workspace_id: string;
};

type FileObjectRow = {
  chat_id: string | null;
  checksum_sha256: string | null;
  created_at: string;
  declared_byte_size: number;
  deleted_at: string | null;
  expires_at: string;
  id: string;
  idempotency_key: string;
  message_id: string | null;
  metadata: Json;
  mime_type: string;
  original_filename: string;
  purpose: string;
  ready_at: string | null;
  request_hash: string;
  status: string;
  storage_bucket: string;
  storage_object_key: string;
  updated_at: string;
  uploaded_by_actor_id: string;
  verified_byte_size: number | null;
  workspace_id: string;
};

type LibraryEntryRow = {
  artifact_id: string | null;
  created_at: string;
  created_by_actor_id: string;
  deleted_at: string | null;
  display_name: string;
  file_id: string | null;
  id: string;
  idempotency_key: string;
  metadata: Json;
  request_hash: string;
  source_type: string;
  updated_at: string;
  workspace_id: string;
};

type FileObjectCleanupJobRow = {
  attempts: number;
  available_at: string;
  completed_at: string | null;
  created_at: string;
  file_id: string | null;
  last_error_code: string | null;
  lease_expires_at: string | null;
  lease_token: string | null;
  reason: string;
  status: string;
  storage_bucket: string;
  storage_object_key: string;
  updated_at: string;
  workspace_id: string;
};

type FileCleanupReconciliationRecord = {
  expired_count: number;
  orphan_count: number;
  queued_count: number;
};

type ConnectorCatalogRow = {
  allowed_capabilities: Json;
  auth_type: string;
  category: string;
  config_version: number;
  created_at: string;
  created_by_actor_id: string | null;
  default_endpoint_url: string;
  default_scopes: Json;
  description: string;
  display_name: string;
  enabled: boolean;
  id: string;
  owner_workspace_id: string | null;
  updated_at: string;
};

type ConnectorInstallationRow = {
  auth_type: string;
  catalog_config_version: number;
  catalog_id: string;
  configuration: Json;
  created_at: string;
  created_by_actor_id: string;
  credential_id: string | null;
  endpoint_url: string;
  failure_code: string | null;
  failure_summary: string | null;
  id: string;
  idempotency_key: string;
  last_health_check_at: string | null;
  last_tool_sync_at: string | null;
  request_hash: string;
  revision: number;
  revoked_at: string | null;
  selected_capabilities: Json;
  status: string;
  updated_at: string;
  workspace_id: string;
};

type ConnectorToolRow = {
  annotations: Json;
  created_at: string;
  description: string;
  discovered_at: string;
  enabled: boolean;
  input_schema: Json;
  installation_id: string;
  name: string;
  output_schema: Json | null;
  schema_hash: string;
  title: string | null;
  updated_at: string;
  workspace_id: string;
};

type ConnectorOAuthTransactionCreatedRecord = {
  actor_id: string;
  expires_at: string;
  id: string;
  installation_id: string;
  redirect_uri: string;
  session_id: string;
  workspace_id: string;
};

type ConnectorOAuthTransactionEnvelopeRecord = {
  algorithm: 'A256GCM';
  authorization_endpoint: string;
  authorization_server: string;
  client_id: string;
  ciphertext: string;
  data_nonce: string;
  data_tag: string;
  envelope_version: 1;
  id: string;
  installation_id: string;
  key_version: string;
  registration_client_uri: string | null;
  redirect_uri: string;
  resource: string;
  scopes: string[];
  token_endpoint: string;
  token_endpoint_auth_method: 'client_secret_basic' | 'client_secret_post' | 'none';
  wrapped_key: string;
  wrapping_nonce: string;
  wrapping_tag: string;
};

type ConnectorOAuthCompletionRecord = {
  completed_at: string;
  installation_id: string;
  replayed: boolean;
  status: 'active';
};

type ConnectorOAuthRefreshClaimRecord = {
  access_credential_id: string;
  access_token_expires_at: string | null;
  binding_revision: number;
  client_credential_id: string | null;
  client_id: string;
  disposition: 'busy' | 'claimed' | 'ready' | 'reauth_required';
  granted_scopes: string[];
  installation_id: string;
  lease_token: string | null;
  refresh_credential_id: string | null;
  resource: string;
  token_endpoint: string;
  token_endpoint_auth_method: 'client_secret_basic' | 'client_secret_post' | 'none';
};

type ConnectorOAuthRefreshCompletionRecord = {
  binding_revision: number;
  installation_id: string;
  refreshed_at: string;
};

type CloudArtifactBundleRecord = {
  artifact_chat_id: string;
  artifact_created_at: string;
  artifact_current_version: number;
  artifact_deleted_at: string | null;
  artifact_id: string;
  artifact_kind: string;
  artifact_metadata: Json;
  artifact_owner_actor_id: string;
  artifact_source_message_id: string | null;
  artifact_source_run_id: string | null;
  artifact_status: string;
  artifact_title: string;
  artifact_updated_at: string;
  version_artifact_id: string;
  version_content: string;
  version_content_format: string;
  version_created_at: string;
  version_created_by_actor_id: string;
  version_id: string;
  version_metadata: Json;
  version_number: number;
  version_source_run_id: string | null;
  workspace_id: string;
};

type ArtifactVersionSummaryRecord = {
  content_format: string;
  created_at: string;
  created_by_actor_id: string;
  id: string;
  metadata: Json;
  source_run_id: string | null;
  version: number;
};

type RunEventRow = {
  attempt: number;
  command_hash: string | null;
  id: string;
  occurred_at: string;
  payload: Json;
  producer: string;
  producer_event_id: string | null;
  run_id: string;
  schema_version: number;
  sequence: number;
  trace_id: string | null;
  type: string;
  workspace_id: string;
};

type RunTransitionReceiptRecord = {
  attempt: number;
  event_id: string;
  event_sequence: number;
  output_message_id: string | null;
  output_message_status: string | null;
  replayed: boolean;
  run_id: string;
  run_status: string;
  updated_at: string;
};

type ChatSubmissionReceiptRecord = {
  created_at: string;
  initial_event_id: string;
  initial_event_sequence: number;
  output_message_id: string;
  output_message_position: number;
  replayed: boolean;
  request_message_id: string;
  request_message_position: number;
  run_id: string;
  run_status: string;
};

type BootstrapRecord = {
  actor_id: string;
  membership_role: string;
  membership_status: string;
  workspace_id: string;
};

type CredentialMetadataRecord = {
  created_at: string;
  created_by_actor_id: string;
  hint: string | null;
  id: string;
  key_version: string;
  label: string;
  last_used_at: string | null;
  provider: string;
  purpose: string;
  revoked_at: string | null;
  scopes: Json;
  status: string;
  updated_at: string;
  workspace_id: string;
};

type CredentialEnvelopeRecord = {
  algorithm: string;
  ciphertext: string;
  credential_id: string;
  data_nonce: string;
  data_tag: string;
  envelope_version: number;
  key_version: string;
  purpose: string;
  wrapped_key: string;
  wrapping_nonce: string;
  wrapping_tag: string;
};

type RateLimitCounterRow = {
  bucket_key: string;
  hit_count: number;
  updated_at: string;
  window_start: string;
  workspace_id: string;
};

type SecurityAuditLogRow = {
  actor_id: string | null;
  created_at: string;
  event_type: string;
  id: string;
  ip_address: string | null;
  metadata: Json;
  target_resource: string | null;
  user_agent: string | null;
  workspace_id: string;
};

type ActorAppearanceRow = {
  actor_id: string;
  workspace_id: string;
  background_object_key: string | null;
  background_object_key_light: string | null;
  background_mime_type: string | null;
  background_byte_size: number | null;
  background_opacity_dark: number | null;
  background_opacity_light: number | null;
  background_updated_at: string | null;
  created_at: string;
  updated_at: string;
};

export interface Database {
  __InternalSupabase: { PostgrestVersion: '14.5' };
  public: {
    Tables: {
      chat_shares: TableDefinition<
        ChatShareRow,
        | 'chat_id'
        | 'created_by_actor_id'
        | 'id'
        | 'message_count'
        | 'snapshot'
        | 'token'
        | 'workspace_id'
      >;
      chat_forks: TableDefinition<
        ChatForkRow,
        | 'fork_chat_id'
        | 'fork_workspace_id'
        | 'forked_by_actor_id'
        | 'id'
        | 'source_chat_id'
        | 'source_workspace_id'
      >;
      turn_checkpoints: TableDefinition<
        TurnCheckpointRow,
        'actor_id' | 'chat_id' | 'stream_id' | 'workspace_id'
      >;
      chat_sandboxes: TableDefinition<
        ChatSandboxRow,
        'chat_id' | 'created_by_actor_id' | 'machine_id' | 'workspace_id'
      >;
      actors: TableDefinition<ActorRow, 'auth_user_id' | 'id'>;
      actor_appearance: TableDefinition<
        ActorAppearanceRow,
        'actor_id' | 'workspace_id'
      >;
      artifact_versions: TableDefinition<
        ArtifactVersionRow,
        | 'artifact_id'
        | 'content'
        | 'created_by_actor_id'
        | 'id'
        | 'idempotency_key'
        | 'request_hash'
        | 'version'
        | 'workspace_id'
      >;
      artifacts: TableDefinition<
        ArtifactRow,
        | 'chat_id'
        | 'creation_hash'
        | 'id'
        | 'idempotency_key'
        | 'kind'
        | 'owner_actor_id'
        | 'title'
        | 'workspace_id'
      >;
      chats: TableDefinition<
        ChatRow,
        'created_by_actor_id' | 'id' | 'model_id' | 'workspace_id'
      >;
      connector_catalog: TableDefinition<
        ConnectorCatalogRow,
        | 'auth_type'
        | 'category'
        | 'default_endpoint_url'
        | 'description'
        | 'display_name'
        | 'id'
      >;
      connector_installations: TableDefinition<
        ConnectorInstallationRow,
        | 'auth_type'
        | 'catalog_config_version'
        | 'catalog_id'
        | 'created_by_actor_id'
        | 'endpoint_url'
        | 'id'
        | 'idempotency_key'
        | 'request_hash'
        | 'workspace_id'
      >;
      connector_tools: TableDefinition<
        ConnectorToolRow,
        | 'description'
        | 'discovered_at'
        | 'input_schema'
        | 'installation_id'
        | 'name'
        | 'schema_hash'
        | 'workspace_id'
      >;
      file_objects: TableDefinition<
        FileObjectRow,
        | 'declared_byte_size'
        | 'expires_at'
        | 'id'
        | 'idempotency_key'
        | 'mime_type'
        | 'original_filename'
        | 'purpose'
        | 'request_hash'
        | 'storage_bucket'
        | 'storage_object_key'
        | 'uploaded_by_actor_id'
        | 'workspace_id'
      >;
      file_object_cleanup_jobs: TableDefinition<
        FileObjectCleanupJobRow,
        | 'storage_bucket'
        | 'storage_object_key'
        | 'workspace_id'
        | 'reason'
      >;
      library_entries: TableDefinition<
        LibraryEntryRow,
        | 'created_by_actor_id'
        | 'display_name'
        | 'id'
        | 'idempotency_key'
        | 'request_hash'
        | 'source_type'
        | 'workspace_id'
      >;
      generation_runs: TableDefinition<
        GenerationRunRow,
        | 'chat_id'
        | 'id'
        | 'idempotency_key'
        | 'initiated_by_actor_id'
        | 'operation_type'
        | 'request_hash'
        | 'workspace_id'
      >;
      memberships: TableDefinition<MembershipRow, 'actor_id' | 'workspace_id'>;
      messages: TableDefinition<
        MessageRow,
        'chat_id' | 'id' | 'position' | 'role' | 'workspace_id'
      >;
      rate_limit_counters: TableDefinition<
        RateLimitCounterRow,
        'bucket_key' | 'window_start' | 'workspace_id'
      >;
      run_events: TableDefinition<
        RunEventRow,
        'id' | 'producer' | 'run_id' | 'sequence' | 'type' | 'workspace_id'
      >;
      security_audit_logs: TableDefinition<
        SecurityAuditLogRow,
        'event_type' | 'workspace_id'
      >;
      workspaces: TableDefinition<WorkspaceRow, 'id' | 'name' | 'owner_actor_id'>;
    };
    Views: { [_ in never]: never };
    Functions: {
      chat_fork_from_share: {
        Args: {
          proposed_chat_id: string;
          proposed_message_ids: string[];
          target_actor_id: string;
          target_model_id: string;
          target_title: string;
          target_token: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_publish: {
        Args: {
          proposed_share_id: string;
          target_actor_id: string;
          target_chat_id: string;
          target_message_count: number;
          target_message_ids: string[];
          target_snapshot: Json;
          target_token: string;
          target_workspace_id: string;
        };
        Returns: ChatShareRow[];
      };
      chat_share_read: {
        Args: {
          target_token: string;
        };
        Returns: {
          chat_id: string;
          message_count: number;
          published_at: string;
          share_id: string;
          snapshot: Json;
          snapshot_updated_at: string;
          snapshot_version: number;
          workspace_id: string;
        }[];
      };
      chat_share_refresh: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_message_count: number;
          target_message_ids: string[];
          target_snapshot: Json;
          target_workspace_id: string;
        };
        Returns: ChatShareRow[];
      };
      chat_unpublish: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_workspace_id: string;
        };
        Returns: ChatShareRow[];
      };
      check_and_increment_rate_limit: {
        Args: {
          target_bucket_key: string;
          target_max_hits: number;
          target_window_start: string;
          target_workspace_id: string;
        };
        Returns: { allowed: boolean; current_hits: number }[];
      };
      artifact_add_version: {
        Args: {
          proposed_version_id: string;
          target_actor_id: string;
          target_artifact_id: string;
          target_artifact_metadata: Json;
          target_content: string;
          target_content_format: string;
          target_idempotency_key: string;
          target_request_hash: string;
          target_source_run_id: string | null;
          target_status: string;
          target_title: string;
          target_version_metadata: Json;
          target_workspace_id: string;
        };
        Returns: CloudArtifactBundleRecord[];
      };
      artifact_create: {
        Args: {
          proposed_artifact_id: string;
          proposed_version_id: string;
          target_actor_id: string;
          target_artifact_metadata: Json;
          target_chat_id: string;
          target_content: string;
          target_content_format: string;
          target_idempotency_key: string;
          target_kind: string;
          target_request_hash: string;
          target_source_message_id: string | null;
          target_source_run_id: string | null;
          target_status: string;
          target_title: string;
          target_version_metadata: Json;
          target_workspace_id: string;
        };
        Returns: CloudArtifactBundleRecord[];
      };
      artifact_list: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_cursor_id?: string | null;
          target_cursor_updated_at?: string | null;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: ArtifactRow[];
      };
      artifact_list_versions: {
        Args: {
          target_actor_id: string;
          target_artifact_id: string;
          target_before_version?: number | null;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: ArtifactVersionSummaryRecord[];
      };
      artifact_read: {
        Args: {
          target_actor_id: string;
          target_artifact_id: string;
          target_workspace_id: string;
        };
        Returns: CloudArtifactBundleRecord[];
      };
      artifact_read_version: {
        Args: {
          target_actor_id: string;
          target_artifact_id: string;
          target_version: number;
          target_workspace_id: string;
        };
        Returns: CloudArtifactBundleRecord[];
      };
      bootstrap_personal_workspace: {
        Args: {
          proposed_actor_id: string;
          proposed_workspace_id: string;
          target_auth_user_id: string;
        };
        Returns: BootstrapRecord[];
      };
      chat_append_message: {
        Args: {
          proposed_message_id: string;
          target_actor_id: string;
          target_attachment_descriptors?: Json;
          target_chat_id: string;
          target_content: string;
          target_model_id?: string | null;
          target_role: string;
          target_source_descriptors?: Json;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      chat_branch: {
        Args: {
          proposed_branch_chat_id: string;
          proposed_message_ids: string[];
          source_chat_id: string;
          target_actor_id: string;
          target_branch_at_position: number;
          target_model_id: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_create: {
        Args: {
          proposed_chat_id: string;
          target_actor_id: string;
          target_mode: string;
          target_model_id: string;
          target_title: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_delete: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_list: {
        Args: {
          target_actor_id: string;
          target_cursor_id?: string | null;
          target_cursor_updated_at?: string | null;
          target_include_archived?: boolean;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_list_messages: {
        Args: {
          target_actor_id: string;
          target_after_position?: number;
          target_chat_id: string;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      chat_list_messages_before: {
        Args: {
          target_actor_id: string;
          target_before_position?: number;
          target_chat_id: string;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      chat_execution_messages: {
        Args: {
          target_actor_id: string;
          target_limit?: number;
          target_run_id: string;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      chat_read: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_rename: {
        Args: {
          target_actor_id: string;
          target_chat_id: string;
          target_title: string;
          target_workspace_id: string;
        };
        Returns: ChatRow[];
      };
      chat_submit: {
        Args: {
          proposed_event_id: string;
          proposed_output_message_id: string;
          proposed_request_message_id: string;
          proposed_run_id: string;
          target_actor_id: string;
          target_attachment_descriptors?: Json;
          target_chat_id: string;
          target_content: string;
          target_idempotency_key: string;
          target_model_id: string;
          target_provider: string;
          target_request_hash: string;
          target_workspace_id: string;
        };
        Returns: ChatSubmissionReceiptRecord[];
      };
      connector_catalog_list: {
        Args: {
          target_actor_id: string;
          target_after_id?: string | null;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: ConnectorCatalogRow[];
      };
      connector_disconnect: {
        Args: {
          proposed_credential_audit_ids: string[];
          target_actor_id: string;
          target_installation_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_health_record: {
        Args: {
          target_actor_id: string;
          target_checked_at: string;
          target_expected_revision: number;
          target_healthy: boolean;
          target_installation_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_install: {
        Args: {
          proposed_installation_id: string;
          target_actor_id: string;
          target_catalog_id: string;
          target_configuration: Json;
          target_credential_id: string | null;
          target_idempotency_key: string;
          target_request_hash: string;
          target_selected_capabilities: Json;
          target_workspace_id: string;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_register_custom: {
        Args: {
          proposed_audit_event_id: string | null;
          proposed_catalog_id: string;
          proposed_credential_id: string | null;
          proposed_installation_id: string;
          target_actor_id: string;
          target_algorithm: string | null;
          target_auth_type: string;
          target_ciphertext: string | null;
          target_data_nonce: string | null;
          target_data_tag: string | null;
          target_description: string;
          target_display_name: string;
          target_endpoint_url: string;
          target_envelope_version: number | null;
          target_hint: string | null;
          target_idempotency_key: string;
          target_key_version: string | null;
          target_request_hash: string;
          target_scopes: Json;
          target_workspace_id: string;
          target_wrapped_key: string | null;
          target_wrapping_nonce: string | null;
          target_wrapping_tag: string | null;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_installation_list: {
        Args: {
          target_actor_id: string;
          target_cursor_id?: string | null;
          target_cursor_updated_at?: string | null;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_installation_read: {
        Args: {
          target_actor_id: string;
          target_installation_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorInstallationRow[];
      };
      connector_tool_authorize: {
        Args: {
          target_actor_id: string;
          target_installation_id: string;
          target_schema_hash: string;
          target_session_id: string;
          target_tool_name: string;
          target_workspace_id: string;
        };
        Returns: ConnectorToolRow[];
      };
      connector_tool_list: {
        Args: {
          target_actor_id: string;
          target_installation_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorToolRow[];
      };
      connector_tools_replace: {
        Args: {
          target_actor_id: string;
          target_discovered_at: string;
          target_installation_id: string;
          target_session_id: string;
          target_tools: Json;
          target_workspace_id: string;
        };
        Returns: ConnectorToolRow[];
      };
      connector_oauth_transaction_create: {
        Args: {
          proposed_transaction_id: string;
          target_actor_id: string;
          target_algorithm: string;
          target_authorization_endpoint: string;
          target_authorization_server: string;
          target_client_id: string;
          target_ciphertext: string;
          target_data_nonce: string;
          target_data_tag: string;
          target_envelope_version: number;
          target_expires_at: string;
          target_installation_id: string;
          target_key_version: string;
          target_registration_client_uri: string | null;
          target_redirect_uri: string;
          target_resource: string;
          target_scopes: string[];
          target_session_id: string;
          target_state_hash: string;
          target_token_endpoint: string;
          target_token_endpoint_auth_method: 'client_secret_basic' | 'client_secret_post' | 'none';
          target_workspace_id: string;
          target_wrapped_key: string;
          target_wrapping_nonce: string;
          target_wrapping_tag: string;
        };
        Returns: ConnectorOAuthTransactionCreatedRecord[];
      };
      connector_oauth_transaction_consume: {
        Args: {
          target_actor_id: string;
          target_session_id: string;
          target_state_hash: string;
          target_workspace_id: string;
        };
        Returns: ConnectorOAuthTransactionEnvelopeRecord[];
      };
      connector_oauth_complete: {
        Args: {
          proposed_access_audit_event_id: string;
          proposed_access_credential_id: string;
          proposed_client_audit_event_id?: string | null;
          proposed_client_credential_id?: string | null;
          proposed_refresh_audit_event_id?: string | null;
          proposed_refresh_credential_id?: string | null;
          target_access_envelope: Json;
          target_access_token_expires_at?: string | null;
          target_actor_id: string;
          target_client_envelope?: Json | null;
          target_granted_scopes?: string[];
          target_refresh_envelope?: Json | null;
          target_session_id: string;
          target_transaction_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorOAuthCompletionRecord[];
      };
      connector_oauth_completion_result: {
        Args: {
          target_actor_id: string;
          target_session_id: string;
          target_state_hash: string;
          target_workspace_id: string;
        };
        Returns: ConnectorOAuthCompletionRecord[];
      };
      connector_oauth_fail: {
        Args: {
          target_actor_id: string;
          target_failure_code: string;
          target_session_id: string;
          target_transaction_id: string;
          target_workspace_id: string;
        };
        Returns: undefined;
      };
      connector_oauth_refresh_claim: {
        Args: {
          proposed_lease_token: string;
          target_actor_id: string;
          target_force?: boolean;
          target_installation_id: string;
          target_session_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorOAuthRefreshClaimRecord[];
      };
      connector_oauth_refresh_complete: {
        Args: {
          proposed_access_create_audit_id: string;
          proposed_access_credential_id: string;
          proposed_access_revoke_audit_id: string;
          proposed_refresh_create_audit_id?: string | null;
          proposed_refresh_credential_id?: string | null;
          proposed_refresh_revoke_audit_id?: string | null;
          target_access_envelope: Json;
          target_access_token_expires_at?: string | null;
          target_actor_id: string;
          target_binding_revision: number;
          target_granted_scopes?: string[];
          target_installation_id: string;
          target_lease_token: string;
          target_refresh_envelope?: Json | null;
          target_session_id: string;
          target_workspace_id: string;
        };
        Returns: ConnectorOAuthRefreshCompletionRecord[];
      };
      connector_oauth_refresh_fail: {
        Args: {
          proposed_refresh_revoke_audit_id?: string | null;
          target_actor_id: string;
          target_binding_revision: number;
          target_failure_code: string;
          target_installation_id: string;
          target_lease_token: string;
          target_requires_reauthorization: boolean;
          target_session_id: string;
          target_workspace_id: string;
        };
        Returns: undefined;
      };
      file_list: {
        Args: {
          target_actor_id: string;
          target_chat_id?: string | null;
          target_cursor_created_at?: string | null;
          target_cursor_id?: string | null;
          target_limit?: number;
          target_purpose?: string | null;
          target_status?: string | null;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_attach_to_message: {
        Args: {
          target_actor_id: string;
          target_attachment_descriptors?: Json | null;
          target_chat_id: string;
          target_file_ids: string[];
          target_message_id: string;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      file_begin_upload: {
        Args: {
          target_actor_id: string;
          target_file_id: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_cleanup_claim: {
        Args: {
          target_lease_token: string;
          target_limit?: number;
        };
        Returns: FileObjectCleanupJobRow[];
      };
      file_cleanup_complete: {
        Args: {
          target_lease_token: string;
          target_storage_bucket: string;
          target_storage_object_key: string;
        };
        Returns: undefined;
      };
      file_cleanup_reconcile: {
        Args: { target_limit?: number };
        Returns: FileCleanupReconciliationRecord[];
      };
      file_cleanup_retry: {
        Args: {
          target_error_code: string;
          target_lease_token: string;
          target_storage_bucket: string;
          target_storage_object_key: string;
        };
        Returns: undefined;
      };
      file_begin_validation: {
        Args: {
          target_actor_id: string;
          target_file_id: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_complete_validation: {
        Args: {
          target_actor_id: string;
          target_checksum_sha256: string;
          target_file_id: string;
          target_mime_type: string;
          target_verified_byte_size: number;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_read: {
        Args: {
          target_actor_id: string;
          target_file_id: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_mark_deleted: {
        Args: {
          target_actor_id: string;
          target_file_id: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_reject_validation: {
        Args: {
          target_actor_id: string;
          target_file_id: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      file_reserve: {
        Args: {
          proposed_file_id: string;
          target_actor_id: string;
          target_chat_id: string | null;
          target_declared_byte_size: number;
          target_idempotency_key: string;
          target_message_id: string | null;
          target_metadata: Json;
          target_mime_type: string;
          target_original_filename: string;
          target_purpose: string;
          target_request_hash: string;
          target_storage_bucket: string;
          target_storage_object_key: string;
          target_workspace_id: string;
        };
        Returns: FileObjectRow[];
      };
      library_entry_create: {
        Args: {
          proposed_entry_id: string;
          target_actor_id: string;
          target_artifact_id: string | null;
          target_display_name: string | null;
          target_file_id: string | null;
          target_idempotency_key: string;
          target_metadata: Json;
          target_request_hash: string;
          target_source_type: string;
          target_workspace_id: string;
        };
        Returns: LibraryEntryRow[];
      };
      library_entry_delete: {
        Args: {
          target_actor_id: string;
          target_entry_id: string;
          target_workspace_id: string;
        };
        Returns: LibraryEntryRow[];
      };
      library_entry_list: {
        Args: {
          target_actor_id: string;
          target_cursor_id?: string | null;
          target_cursor_updated_at?: string | null;
          target_limit?: number;
          target_source_type?: string | null;
          target_workspace_id: string;
        };
        Returns: LibraryEntryRow[];
      };
      library_entry_read: {
        Args: {
          target_actor_id: string;
          target_entry_id: string;
          target_workspace_id: string;
        };
        Returns: LibraryEntryRow[];
      };
      run_append_event: {
        Args: {
          proposed_event_id: string;
          target_actor_id: string;
          target_attempt: number;
          target_payload?: Json;
          target_producer: string;
          target_producer_event_id: string;
          target_run_id: string;
          target_trace_id?: string | null;
          target_type: string;
          target_workspace_id: string;
        };
        Returns: RunEventRow[];
      };
      run_list_events: {
        Args: {
          target_actor_id: string;
          target_after_sequence?: number;
          target_limit?: number;
          target_run_id: string;
          target_workspace_id: string;
        };
        Returns: RunEventRow[];
      };
      run_read: {
        Args: {
          target_actor_id: string;
          target_run_id: string;
          target_workspace_id: string;
        };
        Returns: GenerationRunRow[];
      };
      research_claim_workflow: {
        Args: {
          target_actor_id: string;
          target_attempt: number;
          target_run_id: string;
          target_workflow_execution_id: string;
          target_workspace_id: string;
        };
        Returns: GenerationRunRow[];
      };
      research_checkpoint: {
        Args: {
          proposed_event_id: string;
          target_actor_id: string;
          target_attempt: number;
          target_checkpoint: Json;
          target_command_hash: string;
          target_payload: Json;
          target_producer_event_id: string;
          target_run_id: string;
          target_workspace_id: string;
        };
        Returns: GenerationRunRow[];
      };
      research_submit: {
        Args: {
          proposed_event_id: string;
          proposed_output_message_id: string;
          proposed_request_message_id: string;
          proposed_run_id: string;
          target_actor_id: string;
          target_attachment_descriptors: Json;
          target_chat_id: string;
          target_content: string;
          target_credential_id: string | null;
          target_credential_source: string;
          target_idempotency_key: string;
          target_model_id: string;
          target_provider: string;
          target_request_hash: string;
          target_workspace_id: string;
        };
        Returns: ChatSubmissionReceiptRecord[];
      };
      research_execution_messages: {
        Args: {
          target_actor_id: string;
          target_limit?: number;
          target_run_id: string;
          target_workspace_id: string;
        };
        Returns: MessageRow[];
      };
      run_transition: {
        Args: {
          proposed_event_id: string;
          target_actor_id: string;
          target_attempt: number;
          target_checkpoint?: Json | null;
          target_command_hash: string;
          target_error_code?: string | null;
          target_error_message?: string | null;
          target_expected_status: string;
          target_output_content?: string | null;
          target_payload?: Json;
          target_producer: string;
          target_producer_event_id: string;
          target_run_id: string;
          target_status: string;
          target_trace_id?: string | null;
          target_type: string;
          target_usage?: Json | null;
          target_workspace_id: string;
        };
        Returns: RunTransitionReceiptRecord[];
      };
      vault_create_credential: {
        Args: {
          proposed_audit_event_id: string;
          proposed_credential_id: string;
          target_actor_id: string;
          target_algorithm: string;
          target_ciphertext: string;
          target_data_nonce: string;
          target_data_tag: string;
          target_envelope_version: number;
          target_hint: string | null;
          target_key_version: string;
          target_label: string;
          target_provider: string;
          target_purpose: string;
          target_scopes: Json;
          target_workspace_id: string;
          target_wrapped_key: string;
          target_wrapping_nonce: string;
          target_wrapping_tag: string;
        };
        Returns: CredentialMetadataRecord[];
      };
      vault_list_credentials: {
        Args: {
          target_actor_id: string;
          target_limit?: number;
          target_workspace_id: string;
        };
        Returns: CredentialMetadataRecord[];
      };
      vault_resolve_credential: {
        Args: {
          expected_purpose: string;
          proposed_audit_event_id: string;
          target_actor_id: string;
          target_credential_id: string;
          target_workspace_id: string;
        };
        Returns: CredentialEnvelopeRecord[];
      };
      vault_resolve_provider_credential: {
        Args: {
          expected_provider: string;
          expected_purpose: string;
          proposed_audit_event_id: string;
          target_actor_id: string;
          target_credential_id: string;
          target_workspace_id: string;
        };
        Returns: CredentialEnvelopeRecord[];
      };
      vault_revoke_credential: {
        Args: {
          proposed_audit_event_id: string;
          target_actor_id: string;
          target_credential_id: string;
          target_workspace_id: string;
        };
        Returns: CredentialMetadataRecord[];
      };
      vault_rotate_credential: {
        Args: {
          expected_purpose: string;
          proposed_audit_event_id: string;
          target_actor_id: string;
          target_algorithm: string;
          target_ciphertext: string;
          target_credential_id: string;
          target_data_nonce: string;
          target_data_tag: string;
          target_envelope_version: number;
          target_hint: string | null;
          target_key_version: string;
          target_workspace_id: string;
          target_wrapped_key: string;
          target_wrapping_nonce: string;
          target_wrapping_tag: string;
        };
        Returns: CredentialMetadataRecord[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}

export type Tables<TableName extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][TableName]['Row'];

export type TablesInsert<TableName extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][TableName]['Insert'];

export type TablesUpdate<TableName extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][TableName]['Update'];
