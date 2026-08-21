ALTER TABLE "public"."chats"
  ADD CONSTRAINT "chats_model_id_length_check"
  CHECK (char_length("model_id") BETWEEN 1 AND 200);
--> statement-breakpoint
ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_content_size_check"
  CHECK (octet_length("content") <= 4194304),
  ADD CONSTRAINT "messages_attachment_descriptors_size_check"
  CHECK (octet_length("attachment_descriptors"::text) <= 65536),
  ADD CONSTRAINT "messages_source_descriptors_size_check"
  CHECK (octet_length("source_descriptors"::text) <= 65536);
--> statement-breakpoint
CREATE INDEX "chats_workspace_active_updated_cursor_idx"
  ON "public"."chats" ("workspace_id", "updated_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_create"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "proposed_chat_id" uuid,
  "target_title" text,
  "target_model_id" text,
  "target_mode" text
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  INSERT INTO public.chats (
    id, workspace_id, created_by_actor_id, title, model_id, mode
  ) VALUES (
    proposed_chat_id, target_workspace_id, target_actor_id,
    target_title, target_model_id, target_mode
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN QUERY
  SELECT chat.*
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = proposed_chat_id
    AND chat.created_by_actor_id = target_actor_id
    AND chat.title = target_title
    AND chat.model_id = target_model_id
    AND chat.mode = target_mode
    AND chat.parent_chat_id IS NULL
    AND chat.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Chat command conflicts with an existing resource.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_read"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid
)
RETURNS SETOF public.chats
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
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT chat.* FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_list"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_limit" integer DEFAULT 51,
  "target_cursor_updated_at" timestamptz DEFAULT NULL,
  "target_cursor_id" uuid DEFAULT NULL,
  "target_include_archived" boolean DEFAULT false
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR ((target_cursor_updated_at IS NULL) <> (target_cursor_id IS NULL)) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Chat list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT chat.* FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.deleted_at IS NULL
    AND (target_include_archived OR chat.archived_at IS NULL)
    AND (
      target_cursor_updated_at IS NULL
      OR (chat.updated_at, chat.id) < (target_cursor_updated_at, target_cursor_id)
    )
  ORDER BY chat.updated_at DESC, chat.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_append_message"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "proposed_message_id" uuid,
  "target_role" text,
  "target_content" text,
  "target_attachment_descriptors" jsonb DEFAULT '[]'::jsonb,
  "target_source_descriptors" jsonb DEFAULT '[]'::jsonb
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  next_position bigint;
  resolved_author_actor_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  PERFORM 1
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  resolved_author_actor_id := CASE WHEN target_role = 'user' THEN target_actor_id ELSE NULL END;

  RETURN QUERY
  SELECT message.* FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.id = proposed_message_id
    AND message.author_actor_id IS NOT DISTINCT FROM resolved_author_actor_id
    AND message.role = target_role
    AND message.status = 'accepted'
    AND message.content = target_content
    AND message.attachment_descriptors = target_attachment_descriptors
    AND message.source_descriptors = target_source_descriptors;
  IF FOUND THEN
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.messages AS message WHERE message.id = proposed_message_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Message command conflicts with an existing resource.';
  END IF;

  SELECT COALESCE(MAX(message.position), -1) + 1
  INTO next_position
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id;

  INSERT INTO public.messages (
    id, workspace_id, chat_id, author_actor_id, position, role, status,
    content, attachment_descriptors, source_descriptors
  ) VALUES (
    proposed_message_id, target_workspace_id, target_chat_id,
    resolved_author_actor_id, next_position, target_role, 'accepted',
    target_content, target_attachment_descriptors, target_source_descriptors
  );

  UPDATE public.chats
  SET updated_at = now()
  WHERE workspace_id = target_workspace_id AND id = target_chat_id;

  RETURN QUERY
  SELECT message.* FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.id = proposed_message_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_list_messages"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "target_after_position" bigint DEFAULT -1,
  "target_limit" integer DEFAULT 101
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_after_position < -1 OR target_limit < 1 OR target_limit > 201 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Message list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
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
  SELECT message.* FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.position > target_after_position
  ORDER BY message.position ASC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.chat_create(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_read(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_list(uuid, uuid, integer, timestamptz, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_append_message(uuid, uuid, uuid, uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_list_messages(uuid, uuid, uuid, bigint, integer) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.chat_create(uuid, uuid, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_list(uuid, uuid, integer, timestamptz, uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_append_message(uuid, uuid, uuid, uuid, text, text, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_list_messages(uuid, uuid, uuid, bigint, integer) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
