CREATE TABLE "public"."file_objects" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "uploaded_by_actor_id" uuid NOT NULL,
  "chat_id" uuid,
  "message_id" uuid,
  "purpose" text NOT NULL,
  "storage_bucket" text NOT NULL,
  "storage_object_key" text NOT NULL,
  "original_filename" text NOT NULL,
  "mime_type" text NOT NULL,
  "declared_byte_size" bigint NOT NULL,
  "verified_byte_size" bigint,
  "checksum_sha256" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "idempotency_key" text NOT NULL,
  "request_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "ready_at" timestamptz,
  "deleted_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "file_objects_workspace_id_id_unique" UNIQUE("workspace_id", "id"),
  CONSTRAINT "file_objects_storage_location_unique" UNIQUE("storage_bucket", "storage_object_key"),
  CONSTRAINT "file_objects_uploader_idempotency_unique" UNIQUE("workspace_id", "uploaded_by_actor_id", "idempotency_key"),
  CONSTRAINT "file_objects_workspace_uploader_membership_fk"
    FOREIGN KEY ("workspace_id", "uploaded_by_actor_id")
    REFERENCES "public"."memberships"("workspace_id", "actor_id")
    ON DELETE RESTRICT,
  CONSTRAINT "file_objects_workspace_chat_fk"
    FOREIGN KEY ("workspace_id", "chat_id")
    REFERENCES "public"."chats"("workspace_id", "id")
    ON DELETE CASCADE,
  CONSTRAINT "file_objects_workspace_chat_message_fk"
    FOREIGN KEY ("workspace_id", "chat_id", "message_id")
    REFERENCES "public"."messages"("workspace_id", "chat_id", "id")
    ON DELETE CASCADE,
  CONSTRAINT "file_objects_id_uuid_v7_check"
    CHECK (substring("id"::text from 15 for 1) = '7'),
  CONSTRAINT "file_objects_purpose_check"
    CHECK ("purpose" IN ('artifact-export', 'chat-attachment', 'generated-file', 'library-document')),
  CONSTRAINT "file_objects_chat_attachment_check"
    CHECK ("purpose" <> 'chat-attachment' OR "chat_id" IS NOT NULL),
  CONSTRAINT "file_objects_message_chat_check"
    CHECK ("message_id" IS NULL OR "chat_id" IS NOT NULL),
  CONSTRAINT "file_objects_storage_bucket_check"
    CHECK (
      char_length("storage_bucket") BETWEEN 3 AND 63
      AND "storage_bucket" ~ '^[a-z0-9][a-z0-9._-]*[a-z0-9]$'
    ),
  CONSTRAINT "file_objects_storage_key_check"
    CHECK ("storage_object_key" = "workspace_id"::text || '/' || "id"::text),
  CONSTRAINT "file_objects_filename_check"
    CHECK (char_length("original_filename") BETWEEN 1 AND 255),
  CONSTRAINT "file_objects_mime_type_check"
    CHECK (
      char_length("mime_type") BETWEEN 3 AND 255
      AND "mime_type" ~* '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
    ),
  CONSTRAINT "file_objects_declared_size_check"
    CHECK ("declared_byte_size" BETWEEN 0 AND 20971520),
  CONSTRAINT "file_objects_verified_size_check"
    CHECK ("verified_byte_size" IS NULL OR "verified_byte_size" BETWEEN 0 AND 20971520),
  CONSTRAINT "file_objects_checksum_check"
    CHECK ("checksum_sha256" IS NULL OR "checksum_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "file_objects_status_check"
    CHECK ("status" IN ('pending', 'uploading', 'validating', 'ready', 'failed', 'rejected', 'expired', 'deleted')),
  CONSTRAINT "file_objects_ready_state_check"
    CHECK (
      ("status" <> 'ready' OR "ready_at" IS NOT NULL)
      AND ("ready_at" IS NULL OR "status" IN ('ready', 'deleted'))
    ),
  CONSTRAINT "file_objects_deleted_state_check"
    CHECK (("status" = 'deleted') = ("deleted_at" IS NOT NULL)),
  CONSTRAINT "file_objects_metadata_object_check"
    CHECK (jsonb_typeof("metadata") = 'object'),
  CONSTRAINT "file_objects_metadata_size_check"
    CHECK (octet_length("metadata"::text) <= 32768),
  CONSTRAINT "file_objects_idempotency_key_check"
    CHECK ("idempotency_key" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT "file_objects_request_hash_check"
    CHECK ("request_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX "file_objects_workspace_created_idx"
  ON "public"."file_objects" ("workspace_id", "created_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;
CREATE INDEX "file_objects_workspace_chat_created_idx"
  ON "public"."file_objects" ("workspace_id", "chat_id", "created_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL AND "chat_id" IS NOT NULL;
CREATE INDEX "file_objects_workspace_uploader_idx"
  ON "public"."file_objects" ("workspace_id", "uploaded_by_actor_id");
CREATE INDEX "file_objects_workspace_message_idx"
  ON "public"."file_objects" ("workspace_id", "chat_id", "message_id");
CREATE INDEX "file_objects_pending_expiry_idx"
  ON "public"."file_objects" ("expires_at", "id")
  WHERE "status" = 'pending';
--> statement-breakpoint
ALTER TABLE "public"."file_objects" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_objects FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.file_objects TO authenticated;
GRANT SELECT, INSERT ON TABLE public.file_objects TO service_role;
CREATE POLICY "file_objects_select_member"
  ON "public"."file_objects"
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_workspace_member(file_objects.workspace_id)));
--> statement-breakpoint
CREATE FUNCTION "public"."file_read"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_file_id" uuid
)
RETURNS SETOF public.file_objects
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
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT file.*
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
    AND file.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."file_list"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid DEFAULT NULL,
  "target_purpose" text DEFAULT NULL,
  "target_status" text DEFAULT NULL,
  "target_limit" integer DEFAULT 51,
  "target_cursor_created_at" timestamptz DEFAULT NULL,
  "target_cursor_id" uuid DEFAULT NULL
)
RETURNS SETOF public.file_objects
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR ((target_cursor_created_at IS NULL) <> (target_cursor_id IS NULL))
    OR (
      target_purpose IS NOT NULL
      AND target_purpose NOT IN ('artifact-export', 'chat-attachment', 'generated-file', 'library-document')
    )
    OR (
      target_status IS NOT NULL
      AND target_status NOT IN ('pending', 'uploading', 'validating', 'ready', 'failed', 'rejected', 'expired')
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'File list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File access is not permitted.';
  END IF;
  IF target_chat_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  RETURN QUERY
  SELECT file.*
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.deleted_at IS NULL
    AND (target_chat_id IS NULL OR file.chat_id = target_chat_id)
    AND (target_purpose IS NULL OR file.purpose = target_purpose)
    AND (target_status IS NULL OR file.status = target_status)
    AND (
      target_cursor_created_at IS NULL
      OR (file.created_at, file.id) < (target_cursor_created_at, target_cursor_id)
    )
  ORDER BY file.created_at DESC, file.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."file_reserve"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "proposed_file_id" uuid,
  "target_idempotency_key" text,
  "target_request_hash" text,
  "target_purpose" text,
  "target_storage_bucket" text,
  "target_storage_object_key" text,
  "target_original_filename" text,
  "target_mime_type" text,
  "target_declared_byte_size" bigint,
  "target_chat_id" uuid,
  "target_message_id" uuid,
  "target_metadata" jsonb
)
RETURNS SETOF public.file_objects
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  inserted_file_id uuid;
  existing_file_id uuid;
  existing_request_hash text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR proposed_file_id IS NULL OR target_idempotency_key IS NULL
    OR target_request_hash IS NULL OR target_purpose IS NULL
    OR target_storage_bucket IS NULL OR target_storage_object_key IS NULL
    OR target_original_filename IS NULL OR target_mime_type IS NULL
    OR target_declared_byte_size IS NULL OR target_metadata IS NULL
    OR substring(proposed_file_id::text from 15 for 1) <> '7'
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR target_purpose NOT IN ('artifact-export', 'chat-attachment', 'generated-file', 'library-document')
    OR (target_purpose = 'chat-attachment' AND target_chat_id IS NULL)
    OR (target_message_id IS NOT NULL AND target_chat_id IS NULL)
    OR char_length(target_storage_bucket) NOT BETWEEN 3 AND 63
    OR target_storage_bucket !~ '^[a-z0-9][a-z0-9._-]*[a-z0-9]$'
    OR target_storage_object_key <> target_workspace_id::text || '/' || proposed_file_id::text
    OR char_length(target_original_filename) NOT BETWEEN 1 AND 255
    OR char_length(target_mime_type) NOT BETWEEN 3 AND 255
    OR target_mime_type !~* '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
    OR target_declared_byte_size NOT BETWEEN 0 AND 20971520
    OR jsonb_typeof(target_metadata) <> 'object'
    OR octet_length(target_metadata::text) > 32768
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'File reservation is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File reservation is not permitted.';
  END IF;
  IF target_chat_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;
  IF target_message_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.messages AS message
    WHERE message.workspace_id = target_workspace_id
      AND message.chat_id = target_chat_id
      AND message.id = target_message_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Message was not found.';
  END IF;

  INSERT INTO public.file_objects (
    id, workspace_id, uploaded_by_actor_id, chat_id, message_id, purpose,
    storage_bucket, storage_object_key, original_filename, mime_type,
    declared_byte_size, status, metadata, idempotency_key, request_hash,
    expires_at
  ) VALUES (
    proposed_file_id, target_workspace_id, target_actor_id, target_chat_id,
    target_message_id, target_purpose, target_storage_bucket,
    target_storage_object_key, target_original_filename,
    lower(target_mime_type), target_declared_byte_size, 'pending',
    target_metadata, target_idempotency_key, target_request_hash,
    now() + interval '24 hours'
  )
  ON CONFLICT ON CONSTRAINT file_objects_uploader_idempotency_unique DO NOTHING
  RETURNING file_objects.id INTO inserted_file_id;

  IF inserted_file_id IS NULL THEN
    SELECT file.id, file.request_hash
    INTO existing_file_id, existing_request_hash
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id
      AND file.uploaded_by_actor_id = target_actor_id
      AND file.idempotency_key = target_idempotency_key;
    IF NOT FOUND OR existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'File reservation conflicts with an existing command.';
    END IF;

    RETURN QUERY
    SELECT file.*
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id
      AND file.id = existing_file_id;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT file.*
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = proposed_file_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.file_read(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_list(uuid, uuid, uuid, text, text, integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_reserve(uuid, uuid, uuid, text, text, text, text, text, text, text, bigint, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_list(uuid, uuid, uuid, text, text, integer, timestamptz, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.file_reserve(uuid, uuid, uuid, text, text, text, text, text, text, text, bigint, uuid, uuid, jsonb) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
