-- Keeps chats.model_id in step with the turns that are actually persisted.
--
-- Turns are written through chat_append_message (the newer chat_submit path is
-- not the one the app uses), and that function only touched updated_at. A chat
-- created on sonar and switched to mercury therefore kept model_id = 'sonar'
-- forever, which is what another device — or a private window with no local
-- state — read back as the chat's model.
--
-- The assistant message already carries the model that produced it, so the
-- chat row can take the same value. User messages append with a NULL model and
-- leave the row alone via COALESCE.

CREATE OR REPLACE FUNCTION "public"."chat_append_message"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "proposed_message_id" uuid,
  "target_role" text,
  "target_content" text,
  "target_attachment_descriptors" jsonb,
  "target_source_descriptors" jsonb,
  "target_model_id" text
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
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
    AND message.source_descriptors = target_source_descriptors
    AND message.model_id IS NOT DISTINCT FROM target_model_id;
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
    content, attachment_descriptors, source_descriptors, model_id
  ) VALUES (
    proposed_message_id, target_workspace_id, target_chat_id,
    resolved_author_actor_id, next_position, target_role, 'accepted',
    target_content, target_attachment_descriptors, target_source_descriptors,
    target_model_id
  );

  UPDATE public.chats
  SET updated_at = now(),
    model_id = COALESCE(target_model_id, model_id)
  WHERE workspace_id = target_workspace_id AND id = target_chat_id;

  RETURN QUERY
  SELECT message.* FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.id = proposed_message_id;
END;
$$;

--> statement-breakpoint

-- Repair the chats this already happened to: the row should report the model
-- its newest answer ran on.
UPDATE public.chats AS chat
SET model_id = latest.model_id
FROM (
  SELECT DISTINCT ON (message.chat_id) message.chat_id, message.model_id
  FROM public.messages AS message
  WHERE message.role = 'assistant'
    AND message.model_id IS NOT NULL
  ORDER BY message.chat_id, message.position DESC
) AS latest
WHERE chat.id = latest.chat_id
  AND chat.deleted_at IS NULL
  AND chat.model_id IS DISTINCT FROM latest.model_id;

NOTIFY pgrst, 'reload schema';
