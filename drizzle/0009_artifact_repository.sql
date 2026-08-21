ALTER TABLE "public"."artifacts"
  ADD COLUMN "idempotency_key" text NOT NULL,
  ADD COLUMN "creation_hash" text NOT NULL,
  ADD CONSTRAINT "artifacts_owner_idempotency_unique"
    UNIQUE ("workspace_id", "owner_actor_id", "idempotency_key"),
  ADD CONSTRAINT "artifacts_idempotency_key_check"
    CHECK ("idempotency_key" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  ADD CONSTRAINT "artifacts_creation_hash_check"
    CHECK ("creation_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "artifacts_kind_check"
    CHECK ("kind" IN ('deep-research-report', 'markdown-document')),
  ADD CONSTRAINT "artifacts_metadata_size_check"
    CHECK (octet_length("metadata"::text) <= 65536);
--> statement-breakpoint
ALTER TABLE "public"."artifact_versions"
  ADD COLUMN "idempotency_key" text NOT NULL,
  ADD COLUMN "request_hash" text NOT NULL,
  ADD CONSTRAINT "artifact_versions_creator_idempotency_unique"
    UNIQUE ("workspace_id", "artifact_id", "created_by_actor_id", "idempotency_key"),
  ADD CONSTRAINT "artifact_versions_idempotency_key_check"
    CHECK ("idempotency_key" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  ADD CONSTRAINT "artifact_versions_request_hash_check"
    CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "artifact_versions_content_format_check"
    CHECK (
      char_length("content_format") BETWEEN 1 AND 64
      AND "content_format" ~ '^[a-z][a-z0-9]*(?:[._+-][a-z0-9]+)*$'
    ),
  ADD CONSTRAINT "artifact_versions_content_size_check"
    CHECK (octet_length("content") <= 4194304),
  ADD CONSTRAINT "artifact_versions_metadata_size_check"
    CHECK (octet_length("metadata"::text) <= 65536);
--> statement-breakpoint
DROP INDEX "public"."artifacts_workspace_chat_updated_idx";
CREATE INDEX "artifacts_workspace_chat_updated_idx"
  ON "public"."artifacts" ("workspace_id", "chat_id", "updated_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE public.artifact_versions FROM service_role;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_read"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_artifact_id" uuid
)
RETURNS TABLE (
  "workspace_id" uuid, "artifact_id" uuid, "artifact_chat_id" uuid,
  "artifact_owner_actor_id" uuid, "artifact_source_message_id" uuid,
  "artifact_source_run_id" uuid, "artifact_title" text, "artifact_kind" text,
  "artifact_status" text, "artifact_current_version" integer,
  "artifact_metadata" jsonb, "artifact_deleted_at" timestamptz,
  "artifact_created_at" timestamptz, "artifact_updated_at" timestamptz,
  "version_id" uuid, "version_artifact_id" uuid,
  "version_created_by_actor_id" uuid, "version_source_run_id" uuid,
  "version_number" integer, "version_content_format" text,
  "version_content" text, "version_metadata" jsonb,
  "version_created_at" timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
    artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
    artifact.title, artifact.kind, artifact.status, artifact.current_version,
    artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
    version.id, version.artifact_id, version.created_by_actor_id,
    version.source_run_id, version.version, version.content_format,
    version.content, version.metadata, version.created_at
  FROM public.artifacts AS artifact
  INNER JOIN public.artifact_versions AS version
    ON version.workspace_id = artifact.workspace_id
    AND version.artifact_id = artifact.id
    AND version.version = artifact.current_version
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = target_artifact_id
    AND artifact.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Artifact was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_read_version"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_artifact_id" uuid,
  "target_version" integer
)
RETURNS TABLE (
  "workspace_id" uuid, "artifact_id" uuid, "artifact_chat_id" uuid,
  "artifact_owner_actor_id" uuid, "artifact_source_message_id" uuid,
  "artifact_source_run_id" uuid, "artifact_title" text, "artifact_kind" text,
  "artifact_status" text, "artifact_current_version" integer,
  "artifact_metadata" jsonb, "artifact_deleted_at" timestamptz,
  "artifact_created_at" timestamptz, "artifact_updated_at" timestamptz,
  "version_id" uuid, "version_artifact_id" uuid,
  "version_created_by_actor_id" uuid, "version_source_run_id" uuid,
  "version_number" integer, "version_content_format" text,
  "version_content" text, "version_metadata" jsonb,
  "version_created_at" timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Artifact version is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
    artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
    artifact.title, artifact.kind, artifact.status, artifact.current_version,
    artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
    version.id, version.artifact_id, version.created_by_actor_id,
    version.source_run_id, version.version, version.content_format,
    version.content, version.metadata, version.created_at
  FROM public.artifacts AS artifact
  INNER JOIN public.artifact_versions AS version
    ON version.workspace_id = artifact.workspace_id
    AND version.artifact_id = artifact.id
    AND version.version = target_version
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = target_artifact_id
    AND artifact.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Artifact version was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_list"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "target_limit" integer DEFAULT 51,
  "target_cursor_updated_at" timestamptz DEFAULT NULL,
  "target_cursor_id" uuid DEFAULT NULL
)
RETURNS SETOF public.artifacts
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR ((target_cursor_updated_at IS NULL) <> (target_cursor_id IS NULL))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Artifact list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact access is not permitted.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  RETURN QUERY
  SELECT artifact.* FROM public.artifacts AS artifact
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.chat_id = target_chat_id
    AND artifact.deleted_at IS NULL
    AND (
      target_cursor_updated_at IS NULL
      OR (artifact.updated_at, artifact.id) < (target_cursor_updated_at, target_cursor_id)
    )
  ORDER BY artifact.updated_at DESC, artifact.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_list_versions"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_artifact_id" uuid,
  "target_before_version" integer DEFAULT NULL,
  "target_limit" integer DEFAULT 51
)
RETURNS TABLE (
  "id" uuid, "version" integer, "created_by_actor_id" uuid,
  "source_run_id" uuid, "content_format" text, "metadata" jsonb,
  "created_at" timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR (target_before_version IS NOT NULL AND target_before_version < 1)
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Artifact version list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact access is not permitted.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.artifacts AS artifact
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.id = target_artifact_id
      AND artifact.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Artifact was not found.';
  END IF;

  RETURN QUERY
  SELECT version.id, version.version, version.created_by_actor_id,
    version.source_run_id, version.content_format, version.metadata,
    version.created_at
  FROM public.artifact_versions AS version
  WHERE version.workspace_id = target_workspace_id
    AND version.artifact_id = target_artifact_id
    AND (target_before_version IS NULL OR version.version < target_before_version)
  ORDER BY version.version DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_create"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "proposed_artifact_id" uuid,
  "proposed_version_id" uuid,
  "target_idempotency_key" text,
  "target_request_hash" text,
  "target_title" text,
  "target_kind" text,
  "target_status" text,
  "target_content_format" text,
  "target_content" text,
  "target_artifact_metadata" jsonb,
  "target_version_metadata" jsonb,
  "target_source_message_id" uuid,
  "target_source_run_id" uuid
)
RETURNS TABLE (
  "workspace_id" uuid, "artifact_id" uuid, "artifact_chat_id" uuid,
  "artifact_owner_actor_id" uuid, "artifact_source_message_id" uuid,
  "artifact_source_run_id" uuid, "artifact_title" text, "artifact_kind" text,
  "artifact_status" text, "artifact_current_version" integer,
  "artifact_metadata" jsonb, "artifact_deleted_at" timestamptz,
  "artifact_created_at" timestamptz, "artifact_updated_at" timestamptz,
  "version_id" uuid, "version_artifact_id" uuid,
  "version_created_by_actor_id" uuid, "version_source_run_id" uuid,
  "version_number" integer, "version_content_format" text,
  "version_content" text, "version_metadata" jsonb,
  "version_created_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  inserted_artifact_id uuid;
  existing_artifact_id uuid;
  existing_creation_hash text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR target_chat_id IS NULL OR proposed_artifact_id IS NULL
    OR proposed_version_id IS NULL OR target_idempotency_key IS NULL
    OR target_request_hash IS NULL OR target_title IS NULL
    OR target_kind IS NULL OR target_status IS NULL
    OR target_content_format IS NULL OR target_content IS NULL
    OR target_artifact_metadata IS NULL OR target_version_metadata IS NULL
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR char_length(target_title) NOT BETWEEN 1 AND 300
    OR target_kind NOT IN ('deep-research-report', 'markdown-document')
    OR target_status NOT IN ('streaming', 'complete', 'failed', 'cancelled')
    OR char_length(target_content_format) NOT BETWEEN 1 AND 64
    OR target_content_format !~ '^[a-z][a-z0-9]*(?:[._+-][a-z0-9]+)*$'
    OR octet_length(target_content) > 4194304
    OR jsonb_typeof(target_artifact_metadata) <> 'object'
    OR octet_length(target_artifact_metadata::text) > 65536
    OR jsonb_typeof(target_version_metadata) <> 'object'
    OR octet_length(target_version_metadata::text) > 65536
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Artifact creation is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact creation is not permitted.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;
  IF target_source_message_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.messages AS message
    WHERE message.workspace_id = target_workspace_id
      AND message.chat_id = target_chat_id
      AND message.id = target_source_message_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Artifact source message is invalid.';
  END IF;
  IF target_source_run_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.generation_runs AS run
    WHERE run.workspace_id = target_workspace_id
      AND run.chat_id = target_chat_id
      AND run.id = target_source_run_id
      AND run.initiated_by_actor_id = target_actor_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Artifact source run is invalid.';
  END IF;

  INSERT INTO public.artifacts (
    id, workspace_id, chat_id, owner_actor_id, source_message_id, source_run_id,
    title, kind, status, current_version, metadata,
    idempotency_key, creation_hash
  ) VALUES (
    proposed_artifact_id, target_workspace_id, target_chat_id, target_actor_id,
    target_source_message_id, target_source_run_id, target_title, target_kind,
    target_status, NULL, target_artifact_metadata,
    target_idempotency_key, target_request_hash
  )
  ON CONFLICT (workspace_id, owner_actor_id, idempotency_key) DO NOTHING
  RETURNING artifacts.id INTO inserted_artifact_id;

  IF inserted_artifact_id IS NULL THEN
    SELECT artifact.id, artifact.creation_hash
    INTO existing_artifact_id, existing_creation_hash
    FROM public.artifacts AS artifact
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.owner_actor_id = target_actor_id
      AND artifact.idempotency_key = target_idempotency_key;
    IF NOT FOUND OR existing_creation_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Artifact creation conflicts with an existing command.';
    END IF;

    RETURN QUERY
    SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
      artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
      artifact.title, artifact.kind, artifact.status, artifact.current_version,
      artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
      version.id, version.artifact_id, version.created_by_actor_id,
      version.source_run_id, version.version, version.content_format,
      version.content, version.metadata, version.created_at
    FROM public.artifacts AS artifact
    INNER JOIN public.artifact_versions AS version
      ON version.workspace_id = artifact.workspace_id
      AND version.artifact_id = artifact.id
      AND version.version = 1
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.id = existing_artifact_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Artifact creation state is invalid.';
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.artifact_versions (
    id, workspace_id, artifact_id, created_by_actor_id, source_run_id,
    version, content_format, content, metadata, idempotency_key, request_hash
  ) VALUES (
    proposed_version_id, target_workspace_id, proposed_artifact_id,
    target_actor_id, target_source_run_id, 1, target_content_format,
    target_content, target_version_metadata, target_idempotency_key,
    target_request_hash
  );
  UPDATE public.artifacts AS artifact
  SET current_version = 1, updated_at = now()
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = proposed_artifact_id;

  RETURN QUERY
  SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
    artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
    artifact.title, artifact.kind, artifact.status, artifact.current_version,
    artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
    version.id, version.artifact_id, version.created_by_actor_id,
    version.source_run_id, version.version, version.content_format,
    version.content, version.metadata, version.created_at
  FROM public.artifacts AS artifact
  INNER JOIN public.artifact_versions AS version
    ON version.workspace_id = artifact.workspace_id
    AND version.artifact_id = artifact.id
    AND version.version = 1
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = proposed_artifact_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."artifact_add_version"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_artifact_id" uuid,
  "proposed_version_id" uuid,
  "target_idempotency_key" text,
  "target_request_hash" text,
  "target_title" text,
  "target_status" text,
  "target_content_format" text,
  "target_content" text,
  "target_artifact_metadata" jsonb,
  "target_version_metadata" jsonb,
  "target_source_run_id" uuid
)
RETURNS TABLE (
  "workspace_id" uuid, "artifact_id" uuid, "artifact_chat_id" uuid,
  "artifact_owner_actor_id" uuid, "artifact_source_message_id" uuid,
  "artifact_source_run_id" uuid, "artifact_title" text, "artifact_kind" text,
  "artifact_status" text, "artifact_current_version" integer,
  "artifact_metadata" jsonb, "artifact_deleted_at" timestamptz,
  "artifact_created_at" timestamptz, "artifact_updated_at" timestamptz,
  "version_id" uuid, "version_artifact_id" uuid,
  "version_created_by_actor_id" uuid, "version_source_run_id" uuid,
  "version_number" integer, "version_content_format" text,
  "version_content" text, "version_metadata" jsonb,
  "version_created_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  locked_chat_id uuid;
  locked_current_version integer;
  locked_owner_actor_id uuid;
  locked_status text;
  existing_request_hash text;
  existing_version_number integer;
  next_version integer;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR target_artifact_id IS NULL OR proposed_version_id IS NULL
    OR target_idempotency_key IS NULL OR target_request_hash IS NULL
    OR target_title IS NULL OR target_status IS NULL
    OR target_content_format IS NULL OR target_content IS NULL
    OR target_artifact_metadata IS NULL OR target_version_metadata IS NULL
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR char_length(target_title) NOT BETWEEN 1 AND 300
    OR target_status NOT IN ('streaming', 'complete', 'failed', 'cancelled')
    OR char_length(target_content_format) NOT BETWEEN 1 AND 64
    OR target_content_format !~ '^[a-z][a-z0-9]*(?:[._+-][a-z0-9]+)*$'
    OR octet_length(target_content) > 4194304
    OR jsonb_typeof(target_artifact_metadata) <> 'object'
    OR octet_length(target_artifact_metadata::text) > 65536
    OR jsonb_typeof(target_version_metadata) <> 'object'
    OR octet_length(target_version_metadata::text) > 65536
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Artifact version is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact mutation is not permitted.';
  END IF;

  SELECT artifact.chat_id, artifact.current_version, artifact.owner_actor_id,
    artifact.status
  INTO locked_chat_id, locked_current_version, locked_owner_actor_id,
    locked_status
  FROM public.artifacts AS artifact
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = target_artifact_id
    AND artifact.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Artifact was not found.';
  END IF;
  IF locked_owner_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Artifact mutation is not permitted.';
  END IF;

  SELECT version.version, version.request_hash
  INTO existing_version_number, existing_request_hash
  FROM public.artifact_versions AS version
  WHERE version.workspace_id = target_workspace_id
    AND version.artifact_id = target_artifact_id
    AND version.created_by_actor_id = target_actor_id
    AND version.idempotency_key = target_idempotency_key;
  IF FOUND THEN
    IF existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Artifact version conflicts with an existing command.';
    END IF;
    RETURN QUERY
    SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
      artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
      artifact.title, artifact.kind, artifact.status, artifact.current_version,
      artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
      version.id, version.artifact_id, version.created_by_actor_id,
      version.source_run_id, version.version, version.content_format,
      version.content, version.metadata, version.created_at
    FROM public.artifacts AS artifact
    INNER JOIN public.artifact_versions AS version
      ON version.workspace_id = artifact.workspace_id
      AND version.artifact_id = artifact.id
      AND version.version = existing_version_number
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.id = target_artifact_id;
    RETURN;
  END IF;

  IF NOT (
    (locked_status = 'streaming' AND target_status IN ('streaming', 'complete', 'failed', 'cancelled'))
    OR (locked_status = 'failed' AND target_status IN ('failed', 'complete'))
    OR (locked_status = 'complete' AND target_status = 'complete')
    OR (locked_status = 'cancelled' AND target_status = 'cancelled')
  ) OR locked_current_version IS NULL OR locked_current_version < 1
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Artifact status transition is invalid.';
  END IF;
  IF target_source_run_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.generation_runs AS run
    WHERE run.workspace_id = target_workspace_id
      AND run.chat_id = locked_chat_id
      AND run.id = target_source_run_id
      AND run.initiated_by_actor_id = target_actor_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Artifact source run is invalid.';
  END IF;

  next_version := locked_current_version + 1;
  INSERT INTO public.artifact_versions (
    id, workspace_id, artifact_id, created_by_actor_id, source_run_id,
    version, content_format, content, metadata, idempotency_key, request_hash
  ) VALUES (
    proposed_version_id, target_workspace_id, target_artifact_id,
    target_actor_id, target_source_run_id, next_version, target_content_format,
    target_content, target_version_metadata, target_idempotency_key,
    target_request_hash
  );
  UPDATE public.artifacts AS artifact
  SET title = target_title,
    status = target_status,
    current_version = next_version,
    metadata = target_artifact_metadata,
    source_run_id = COALESCE(target_source_run_id, artifact.source_run_id),
    updated_at = now()
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = target_artifact_id;

  RETURN QUERY
  SELECT artifact.workspace_id, artifact.id, artifact.chat_id,
    artifact.owner_actor_id, artifact.source_message_id, artifact.source_run_id,
    artifact.title, artifact.kind, artifact.status, artifact.current_version,
    artifact.metadata, artifact.deleted_at, artifact.created_at, artifact.updated_at,
    version.id, version.artifact_id, version.created_by_actor_id,
    version.source_run_id, version.version, version.content_format,
    version.content, version.metadata, version.created_at
  FROM public.artifacts AS artifact
  INNER JOIN public.artifact_versions AS version
    ON version.workspace_id = artifact.workspace_id
    AND version.artifact_id = artifact.id
    AND version.version = next_version
  WHERE artifact.workspace_id = target_workspace_id
    AND artifact.id = target_artifact_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.artifact_read(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.artifact_read_version(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.artifact_list(uuid, uuid, uuid, integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.artifact_list_versions(uuid, uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.artifact_create(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, jsonb, jsonb, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.artifact_add_version(uuid, uuid, uuid, uuid, text, text, text, text, text, text, jsonb, jsonb, uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.artifact_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.artifact_read_version(uuid, uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.artifact_list(uuid, uuid, uuid, integer, timestamptz, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.artifact_list_versions(uuid, uuid, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.artifact_create(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, jsonb, jsonb, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.artifact_add_version(uuid, uuid, uuid, uuid, text, text, text, text, text, text, jsonb, jsonb, uuid) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
