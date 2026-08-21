CREATE TABLE "library_entries" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "created_by_actor_id" uuid NOT NULL,
  "source_type" text NOT NULL,
  "file_id" uuid,
  "artifact_id" uuid,
  "display_name" text NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "idempotency_key" text NOT NULL,
  "request_hash" text NOT NULL,
  "deleted_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "library_entries_workspace_id_id_unique" UNIQUE("workspace_id", "id"),
  CONSTRAINT "library_entries_creator_idempotency_unique"
    UNIQUE("workspace_id", "created_by_actor_id", "idempotency_key"),
  CONSTRAINT "library_entries_workspace_creator_membership_fk"
    FOREIGN KEY ("workspace_id", "created_by_actor_id")
    REFERENCES "public"."memberships"("workspace_id", "actor_id")
    ON DELETE RESTRICT,
  CONSTRAINT "library_entries_workspace_file_fk"
    FOREIGN KEY ("workspace_id", "file_id")
    REFERENCES "public"."file_objects"("workspace_id", "id")
    ON DELETE RESTRICT,
  CONSTRAINT "library_entries_workspace_artifact_fk"
    FOREIGN KEY ("workspace_id", "artifact_id")
    REFERENCES "public"."artifacts"("workspace_id", "id")
    ON DELETE RESTRICT,
  CONSTRAINT "library_entries_id_uuid_v7_check"
    CHECK (substring("id"::text from 15 for 1) = '7'),
  CONSTRAINT "library_entries_source_check" CHECK (
    ("source_type" = 'file' AND "file_id" IS NOT NULL AND "artifact_id" IS NULL)
    OR
    ("source_type" = 'artifact' AND "artifact_id" IS NOT NULL AND "file_id" IS NULL)
  ),
  CONSTRAINT "library_entries_display_name_check"
    CHECK (char_length("display_name") BETWEEN 1 AND 255),
  CONSTRAINT "library_entries_metadata_object_check"
    CHECK (jsonb_typeof("metadata") = 'object'),
  CONSTRAINT "library_entries_metadata_size_check"
    CHECK (octet_length("metadata"::text) <= 32768),
  CONSTRAINT "library_entries_idempotency_key_check"
    CHECK ("idempotency_key" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT "library_entries_request_hash_check"
    CHECK ("request_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "library_entries_workspace_file_active_unique"
  ON "library_entries" ("workspace_id", "file_id")
  WHERE "deleted_at" IS NULL AND "file_id" IS NOT NULL;
CREATE UNIQUE INDEX "library_entries_workspace_artifact_active_unique"
  ON "library_entries" ("workspace_id", "artifact_id")
  WHERE "deleted_at" IS NULL AND "artifact_id" IS NOT NULL;
CREATE INDEX "library_entries_workspace_updated_idx"
  ON "library_entries" ("workspace_id", "updated_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;
CREATE INDEX "library_entries_workspace_type_updated_idx"
  ON "library_entries" ("workspace_id", "source_type", "updated_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;
CREATE INDEX "library_entries_workspace_creator_idx"
  ON "library_entries" ("workspace_id", "created_by_actor_id");
--> statement-breakpoint
ALTER TABLE "library_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.library_entries
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.library_entries TO service_role;
--> statement-breakpoint
ALTER TABLE public.file_object_cleanup_jobs
  DROP CONSTRAINT file_object_cleanup_jobs_reason_check;
ALTER TABLE public.file_object_cleanup_jobs
  ADD CONSTRAINT file_object_cleanup_jobs_reason_check CHECK (
    reason IN (
      'explicit_delete', 'chat_delete', 'library_release',
      'staging_expired', 'validation_failed', 'orphaned_object'
    )
  );
--> statement-breakpoint
CREATE FUNCTION public.library_entry_create(
  target_workspace_id uuid,
  target_actor_id uuid,
  proposed_entry_id uuid,
  target_source_type text,
  target_file_id uuid,
  target_artifact_id uuid,
  target_display_name text,
  target_metadata jsonb,
  target_idempotency_key text,
  target_request_hash text
)
RETURNS SETOF public.library_entries
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  source_display_name text;
  existing_request_hash text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR proposed_entry_id IS NULL OR target_source_type IS NULL
    OR target_metadata IS NULL OR target_idempotency_key IS NULL
    OR target_request_hash IS NULL
    OR substring(proposed_entry_id::text from 15 for 1) <> '7'
    OR target_source_type NOT IN ('file', 'artifact')
    OR (target_source_type = 'file' AND (target_file_id IS NULL OR target_artifact_id IS NOT NULL))
    OR (target_source_type = 'artifact' AND (target_artifact_id IS NULL OR target_file_id IS NOT NULL))
    OR (target_display_name IS NOT NULL AND char_length(btrim(target_display_name)) NOT BETWEEN 1 AND 255)
    OR jsonb_typeof(target_metadata) <> 'object'
    OR octet_length(target_metadata::text) > 32768
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Library entry input is invalid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Library access is not permitted.';
  END IF;

  SELECT entry.request_hash INTO existing_request_hash
  FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.created_by_actor_id = target_actor_id
    AND entry.idempotency_key = target_idempotency_key;
  IF FOUND THEN
    IF existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = 'P0003', MESSAGE = 'Library idempotency conflict.';
    END IF;
    RETURN QUERY
    SELECT entry.* FROM public.library_entries AS entry
    WHERE entry.workspace_id = target_workspace_id
      AND entry.created_by_actor_id = target_actor_id
      AND entry.idempotency_key = target_idempotency_key;
    RETURN;
  END IF;

  IF target_source_type = 'file' THEN
    SELECT file.original_filename INTO source_display_name
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id
      AND file.status = 'ready'
      AND file.deleted_at IS NULL
      AND file.verified_byte_size IS NOT NULL
      AND file.checksum_sha256 IS NOT NULL
    FOR UPDATE;
  ELSE
    SELECT artifact.title INTO source_display_name
    FROM public.artifacts AS artifact
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.id = target_artifact_id
      AND artifact.status = 'complete'
      AND artifact.current_version IS NOT NULL
      AND artifact.deleted_at IS NULL
    FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Library source is not available.';
  END IF;

  INSERT INTO public.library_entries (
    id, workspace_id, created_by_actor_id, source_type, file_id, artifact_id,
    display_name, metadata, idempotency_key, request_hash
  ) VALUES (
    proposed_entry_id, target_workspace_id, target_actor_id, target_source_type,
    target_file_id, target_artifact_id,
    COALESCE(NULLIF(btrim(target_display_name), ''), source_display_name),
    target_metadata, target_idempotency_key, target_request_hash
  )
  ON CONFLICT ON CONSTRAINT library_entries_creator_idempotency_unique DO NOTHING;

  IF NOT FOUND THEN
    SELECT entry.request_hash INTO existing_request_hash
    FROM public.library_entries AS entry
    WHERE entry.workspace_id = target_workspace_id
      AND entry.created_by_actor_id = target_actor_id
      AND entry.idempotency_key = target_idempotency_key;
    IF NOT FOUND OR existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = 'P0003', MESSAGE = 'Library idempotency conflict.';
    END IF;
  END IF;

  RETURN QUERY
  SELECT entry.* FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.created_by_actor_id = target_actor_id
    AND entry.idempotency_key = target_idempotency_key;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.library_entry_read(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_entry_id uuid
)
RETURNS SETOF public.library_entries
LANGUAGE plpgsql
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
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Library access is not permitted.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.library_entries AS entry
    WHERE entry.workspace_id = target_workspace_id
      AND entry.id = target_entry_id
      AND entry.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Library entry was not found.';
  END IF;

  RETURN QUERY
  SELECT entry.* FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.id = target_entry_id
    AND entry.deleted_at IS NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.library_entry_list(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_source_type text DEFAULT NULL,
  target_limit integer DEFAULT 51,
  target_cursor_updated_at timestamptz DEFAULT NULL,
  target_cursor_id uuid DEFAULT NULL
)
RETURNS SETOF public.library_entries
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR (target_source_type IS NOT NULL AND target_source_type NOT IN ('file', 'artifact'))
    OR ((target_cursor_updated_at IS NULL) <> (target_cursor_id IS NULL))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Library list input is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Library access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT entry.* FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.deleted_at IS NULL
    AND (target_source_type IS NULL OR entry.source_type = target_source_type)
    AND (
      target_cursor_updated_at IS NULL
      OR (entry.updated_at, entry.id) < (target_cursor_updated_at, target_cursor_id)
    )
  ORDER BY entry.updated_at DESC, entry.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.library_entry_delete(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_entry_id uuid
)
RETURNS SETOF public.library_entries
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_entry public.library_entries%ROWTYPE;
  target_role text;
  deletion_timestamp timestamptz;
  source_file public.file_objects%ROWTYPE;
  source_artifact public.artifacts%ROWTYPE;
BEGIN
  SELECT membership.role INTO target_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Library deletion is not permitted.';
  END IF;

  SELECT entry.* INTO target_entry
  FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.id = target_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Library entry was not found.';
  END IF;

  IF target_entry.source_type = 'file' THEN
    SELECT file.* INTO source_file
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id AND file.id = target_entry.file_id
    FOR UPDATE;
  ELSE
    SELECT artifact.* INTO source_artifact
    FROM public.artifacts AS artifact
    WHERE artifact.workspace_id = target_workspace_id AND artifact.id = target_entry.artifact_id
    FOR UPDATE;
  END IF;

  SELECT entry.* INTO target_entry
  FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id
    AND entry.id = target_entry_id
  FOR UPDATE;

  IF target_entry.created_by_actor_id <> target_actor_id
    AND target_role NOT IN ('owner', 'admin')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Library deletion is not permitted.';
  END IF;

  deletion_timestamp := COALESCE(target_entry.deleted_at, now());
  IF target_entry.deleted_at IS NULL THEN
    UPDATE public.library_entries AS entry
    SET deleted_at = deletion_timestamp, updated_at = now()
    WHERE entry.workspace_id = target_workspace_id AND entry.id = target_entry_id;

    IF target_entry.source_type = 'file'
      AND NOT EXISTS (
        SELECT 1 FROM public.library_entries AS entry
        WHERE entry.workspace_id = target_workspace_id
          AND entry.file_id = target_entry.file_id
          AND entry.deleted_at IS NULL
      )
      AND (
        source_file.purpose = 'library-document'
        OR EXISTS (
          SELECT 1 FROM public.chats AS chat
          WHERE chat.workspace_id = target_workspace_id
            AND chat.id = source_file.chat_id
            AND chat.deleted_at IS NOT NULL
        )
      )
    THEN
      UPDATE public.file_objects AS file
      SET status = 'deleted', deleted_at = COALESCE(file.deleted_at, deletion_timestamp),
          updated_at = now()
      WHERE file.workspace_id = target_workspace_id
        AND file.id = target_entry.file_id
        AND file.status <> 'deleted';

      INSERT INTO public.file_object_cleanup_jobs (
        workspace_id, file_id, storage_bucket, storage_object_key,
        reason, available_at
      ) VALUES (
        source_file.workspace_id, source_file.id, source_file.storage_bucket,
        source_file.storage_object_key, 'library_release',
        GREATEST(source_file.expires_at, now())
      )
      ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;
    ELSIF target_entry.source_type = 'artifact'
      AND NOT EXISTS (
        SELECT 1 FROM public.library_entries AS entry
        WHERE entry.workspace_id = target_workspace_id
          AND entry.artifact_id = target_entry.artifact_id
          AND entry.deleted_at IS NULL
      )
      AND EXISTS (
        SELECT 1 FROM public.chats AS chat
        WHERE chat.workspace_id = target_workspace_id
          AND chat.id = source_artifact.chat_id
          AND chat.deleted_at IS NOT NULL
      )
    THEN
      UPDATE public.artifacts AS artifact
      SET deleted_at = COALESCE(artifact.deleted_at, deletion_timestamp), updated_at = now()
      WHERE artifact.workspace_id = target_workspace_id
        AND artifact.id = target_entry.artifact_id;
    END IF;
  END IF;

  RETURN QUERY
  SELECT entry.* FROM public.library_entries AS entry
  WHERE entry.workspace_id = target_workspace_id AND entry.id = target_entry_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.file_mark_deleted(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_file_id uuid
)
RETURNS SETOF public.file_objects
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_file public.file_objects%ROWTYPE;
  target_role text;
  deletion_timestamp timestamptz;
BEGIN
  SELECT membership.role INTO target_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File deletion is not permitted.';
  END IF;

  SELECT file.* INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id AND file.id = target_file_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;

  IF target_file.uploaded_by_actor_id <> target_actor_id
    AND target_role NOT IN ('owner', 'admin')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File deletion is not permitted.';
  END IF;
  IF target_file.status <> 'deleted' AND EXISTS (
    SELECT 1 FROM public.library_entries AS entry
    WHERE entry.workspace_id = target_workspace_id
      AND entry.file_id = target_file_id
      AND entry.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0003', MESSAGE = 'File has an active library reference.';
  END IF;

  deletion_timestamp := COALESCE(target_file.deleted_at, now());
  IF target_file.status <> 'deleted' THEN
    UPDATE public.file_objects AS file
    SET status = 'deleted', deleted_at = deletion_timestamp, updated_at = now()
    WHERE file.workspace_id = target_workspace_id AND file.id = target_file_id;
  END IF;

  INSERT INTO public.file_object_cleanup_jobs (
    workspace_id, file_id, storage_bucket, storage_object_key, reason, available_at
  ) VALUES (
    target_file.workspace_id, target_file.id, target_file.storage_bucket,
    target_file.storage_object_key, 'explicit_delete',
    GREATEST(target_file.expires_at, now())
  )
  ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;

  RETURN QUERY SELECT file.* FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.chat_delete(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_chat_id uuid
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  deletion_timestamp timestamptz;
  existing_deleted_at timestamptz;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  SELECT chat.deleted_at INTO existing_deleted_at
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id AND chat.id = target_chat_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  deletion_timestamp := COALESCE(existing_deleted_at, now());
  IF existing_deleted_at IS NULL THEN
    PERFORM 1 FROM public.artifacts AS artifact
    WHERE artifact.workspace_id = target_workspace_id AND artifact.chat_id = target_chat_id
    ORDER BY artifact.id FOR UPDATE;
    PERFORM 1 FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id AND file.chat_id = target_chat_id
    ORDER BY file.id FOR UPDATE;

    UPDATE public.artifacts AS artifact
    SET deleted_at = COALESCE(artifact.deleted_at, deletion_timestamp), updated_at = now()
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.chat_id = target_chat_id
      AND NOT EXISTS (
        SELECT 1 FROM public.library_entries AS entry
        WHERE entry.workspace_id = target_workspace_id
          AND entry.artifact_id = artifact.id
          AND entry.deleted_at IS NULL
      );

    INSERT INTO public.file_object_cleanup_jobs (
      workspace_id, file_id, storage_bucket, storage_object_key, reason, available_at
    )
    SELECT file.workspace_id, file.id, file.storage_bucket,
      file.storage_object_key, 'chat_delete', GREATEST(file.expires_at, now())
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id
      AND file.chat_id = target_chat_id
      AND NOT EXISTS (
        SELECT 1 FROM public.library_entries AS entry
        WHERE entry.workspace_id = target_workspace_id
          AND entry.file_id = file.id
          AND entry.deleted_at IS NULL
      )
    ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;

    UPDATE public.file_objects AS file
    SET status = 'deleted', deleted_at = COALESCE(file.deleted_at, deletion_timestamp),
        updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.chat_id = target_chat_id
      AND NOT EXISTS (
        SELECT 1 FROM public.library_entries AS entry
        WHERE entry.workspace_id = target_workspace_id
          AND entry.file_id = file.id
          AND entry.deleted_at IS NULL
      );

    UPDATE public.generation_runs AS run
    SET cancellation_requested_at = COALESCE(run.cancellation_requested_at, deletion_timestamp),
        updated_at = now()
    WHERE run.workspace_id = target_workspace_id
      AND run.chat_id = target_chat_id
      AND run.status IN ('queued', 'running', 'waiting');

    UPDATE public.chats AS chat
    SET deleted_at = deletion_timestamp, updated_at = now()
    WHERE chat.workspace_id = target_workspace_id AND chat.id = target_chat_id;
  END IF;

  RETURN QUERY SELECT chat.* FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id AND chat.id = target_chat_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.library_entry_create(uuid, uuid, uuid, text, uuid, uuid, text, jsonb, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.library_entry_read(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.library_entry_list(uuid, uuid, text, integer, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.library_entry_delete(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.library_entry_create(uuid, uuid, uuid, text, uuid, uuid, text, jsonb, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.library_entry_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.library_entry_list(uuid, uuid, text, integer, timestamptz, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.library_entry_delete(uuid, uuid, uuid) TO service_role;
GRANT UPDATE (deleted_at, updated_at) ON TABLE public.artifacts TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
