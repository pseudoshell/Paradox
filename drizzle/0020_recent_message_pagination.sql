CREATE FUNCTION "public"."chat_list_messages_before"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "target_before_position" bigint DEFAULT NULL,
  "target_limit" integer DEFAULT 101
)
RETURNS SETOF "public"."messages"
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF (target_before_position IS NOT NULL AND target_before_position < 0)
    OR target_limit < 1 OR target_limit > 201
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Message list request is invalid.';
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
  IF NOT EXISTS (
    SELECT 1
    FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  RETURN QUERY
  SELECT recent.*
  FROM (
    SELECT message.*
    FROM public.messages AS message
    WHERE message.workspace_id = target_workspace_id
      AND message.chat_id = target_chat_id
      AND (
        target_before_position IS NULL
        OR message.position < target_before_position
      )
    ORDER BY message.position DESC
    LIMIT target_limit
  ) AS recent
  ORDER BY recent.position ASC;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.chat_list_messages_before(uuid, uuid, uuid, bigint, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_list_messages_before(uuid, uuid, uuid, bigint, integer) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
