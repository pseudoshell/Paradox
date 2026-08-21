CREATE FUNCTION "public"."chat_rename"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "target_title" text
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_title IS NULL
    OR target_title <> btrim(target_title)
    OR char_length(target_title) NOT BETWEEN 1 AND 200
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Chat title is invalid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  RETURN QUERY
  UPDATE public.chats AS chat
  SET title = target_title,
      updated_at = now()
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL
  RETURNING chat.*;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."chat_delete"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid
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
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  SELECT chat.deleted_at
  INTO existing_deleted_at
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  deletion_timestamp := COALESCE(existing_deleted_at, now());

  IF existing_deleted_at IS NULL THEN
    UPDATE public.artifacts AS artifact
    SET deleted_at = COALESCE(artifact.deleted_at, deletion_timestamp),
        updated_at = now()
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.chat_id = target_chat_id;

    UPDATE public.file_objects AS file_object
    SET deleted_at = COALESCE(file_object.deleted_at, deletion_timestamp),
        updated_at = now()
    WHERE file_object.workspace_id = target_workspace_id
      AND file_object.chat_id = target_chat_id;

    UPDATE public.generation_runs AS run
    SET cancellation_requested_at = COALESCE(
          run.cancellation_requested_at,
          deletion_timestamp
        ),
        updated_at = now()
    WHERE run.workspace_id = target_workspace_id
      AND run.chat_id = target_chat_id
      AND run.status IN ('queued', 'running', 'waiting');

    UPDATE public.chats AS chat
    SET deleted_at = deletion_timestamp,
        updated_at = now()
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id;
  END IF;

  RETURN QUERY
  SELECT chat.*
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.chat_rename(uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_delete(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.chat_rename(uuid, uuid, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_delete(uuid, uuid, uuid)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';

