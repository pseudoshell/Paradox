CREATE OR REPLACE FUNCTION "public"."chat_branch"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "source_chat_id" uuid,
  "proposed_branch_chat_id" uuid,
  "target_branch_at_position" bigint,
  "target_model_id" text,
  "proposed_message_ids" uuid[]
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  source_chat public.chats%ROWTYPE;
  existing_branch public.chats%ROWTYPE;
  source_message_count bigint;
BEGIN
  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR source_chat_id IS NULL
    OR proposed_branch_chat_id IS NULL
    OR proposed_branch_chat_id = source_chat_id
    OR target_branch_at_position IS NULL
    OR target_branch_at_position NOT BETWEEN 0 AND 1999
    OR target_model_id IS NULL
    OR target_model_id <> btrim(target_model_id)
    OR char_length(target_model_id) NOT BETWEEN 1 AND 200
    OR proposed_message_ids IS NULL
    OR cardinality(proposed_message_ids) <> target_branch_at_position + 1
    OR EXISTS (
      SELECT 1
      FROM unnest(proposed_message_ids) AS proposed(message_id)
      WHERE proposed.message_id IS NULL
        OR substring(proposed.message_id::text from 15 for 1) <> '7'
    )
    OR (
      SELECT count(DISTINCT proposed.message_id)
      FROM unnest(proposed_message_ids) AS proposed(message_id)
    ) <> cardinality(proposed_message_ids)
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Chat branch request is invalid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat branch is not permitted.';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(proposed_branch_chat_id::text, 7210601)
  );

  SELECT chat.*
  INTO source_chat
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = source_chat_id
    AND chat.deleted_at IS NULL
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Source chat was not found.';
  END IF;

  SELECT chat.*
  INTO existing_branch
  FROM public.chats AS chat
  WHERE chat.id = proposed_branch_chat_id
  FOR SHARE;
  IF FOUND THEN
    IF existing_branch.workspace_id <> target_workspace_id
      OR existing_branch.created_by_actor_id <> target_actor_id
      OR existing_branch.parent_chat_id IS DISTINCT FROM source_chat_id
      OR existing_branch.branch_at_position IS DISTINCT FROM target_branch_at_position
      OR existing_branch.model_id <> target_model_id
      OR existing_branch.mode <> source_chat.mode
      OR existing_branch.deleted_at IS NOT NULL
      OR (
        SELECT count(*)
        FROM public.messages AS message
        WHERE message.workspace_id = target_workspace_id
          AND message.chat_id = proposed_branch_chat_id
          AND message.position BETWEEN 0 AND target_branch_at_position
      ) <> target_branch_at_position + 1
    THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Chat branch conflicts with existing state.';
    END IF;

    RETURN QUERY
    SELECT chat.*
    FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = proposed_branch_chat_id;
    RETURN;
  END IF;

  SELECT count(*)
  INTO source_message_count
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = source_chat_id
    AND message.position BETWEEN 0 AND target_branch_at_position;

  IF source_message_count <> target_branch_at_position + 1
    OR EXISTS (
      SELECT 1
      FROM public.messages AS message
      WHERE message.workspace_id = target_workspace_id
        AND message.chat_id = source_chat_id
        AND message.position BETWEEN 0 AND target_branch_at_position
        AND message.status = 'streaming'
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Source chat cannot be branched at that position.';
  END IF;

  INSERT INTO public.chats (
    id, workspace_id, created_by_actor_id, parent_chat_id,
    branch_at_position, title, model_id, mode
  ) VALUES (
    proposed_branch_chat_id, target_workspace_id, target_actor_id,
    source_chat_id, target_branch_at_position,
    left(source_chat.title, 191) || ' (branch)', target_model_id,
    source_chat.mode
  );

  INSERT INTO public.messages (
    id, workspace_id, chat_id, author_actor_id, position, role, status,
    content, attachment_descriptors, source_descriptors, error_code,
    error_message, completed_at, created_at, updated_at
  )
  SELECT
    proposed_message_ids[(message.position + 1)::integer],
    target_workspace_id,
    proposed_branch_chat_id,
    message.author_actor_id,
    message.position,
    message.role,
    message.status,
    message.content,
    message.attachment_descriptors,
    message.source_descriptors,
    message.error_code,
    message.error_message,
    message.completed_at,
    message.created_at,
    message.updated_at
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = source_chat_id
    AND message.position BETWEEN 0 AND target_branch_at_position
  ORDER BY message.position;

  RETURN QUERY
  SELECT chat.*
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = proposed_branch_chat_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.chat_branch(uuid, uuid, uuid, uuid, bigint, text, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_branch(uuid, uuid, uuid, uuid, bigint, text, uuid[])
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
