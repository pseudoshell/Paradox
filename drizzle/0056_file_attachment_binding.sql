-- Lets a turn bind the files it shared to the message that carries them.
--
-- Additive only: it grants UPDATE on three columns of file_objects that no
-- caller had before, and adds one function. Nothing existing is altered.
GRANT UPDATE (
  chat_id,
  message_id,
  purpose,
  updated_at
) ON TABLE public.file_objects TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.file_attach_to_message(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_chat_id uuid,
  target_message_id uuid,
  target_file_ids uuid[],
  target_attachment_descriptors jsonb DEFAULT NULL
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  requested_file_count integer;
  distinct_file_count integer;
  bound_file_count integer;
BEGIN
  IF target_file_ids IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'No files were given to attach.';
  END IF;

  requested_file_count := coalesce(array_length(target_file_ids, 1), 0);
  IF requested_file_count = 0 OR requested_file_count > 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'No files were given to attach.';
  END IF;

  SELECT count(DISTINCT requested.file_id) INTO distinct_file_count
  FROM unnest(target_file_ids) AS requested(file_id);
  IF distinct_file_count <> requested_file_count THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A file was given to attach twice.';
  END IF;

  IF target_attachment_descriptors IS NOT NULL
    AND (
      jsonb_typeof(target_attachment_descriptors) <> 'array'
      OR jsonb_array_length(target_attachment_descriptors) > 64
      OR octet_length(target_attachment_descriptors::text) > 65536
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'The attachment descriptors are not valid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  PERFORM 1
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.id = target_message_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Message was not found.';
  END IF;

  UPDATE public.file_objects AS file
  SET chat_id = target_chat_id,
      message_id = target_message_id,
      purpose = 'chat-attachment',
      updated_at = now()
  WHERE file.workspace_id = target_workspace_id
    AND file.id = ANY(target_file_ids)
    AND file.status = 'ready'
    AND file.deleted_at IS NULL
    AND (
      file.chat_id IS NULL
      OR (file.chat_id = target_chat_id AND file.message_id = target_message_id)
    );
  GET DIAGNOSTICS bound_file_count = ROW_COUNT;
  IF bound_file_count <> requested_file_count THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'A file given to attach is not available.';
  END IF;

  IF target_attachment_descriptors IS NOT NULL THEN
    UPDATE public.messages AS message
    SET attachment_descriptors = target_attachment_descriptors,
        updated_at = now()
    WHERE message.workspace_id = target_workspace_id
      AND message.chat_id = target_chat_id
      AND message.id = target_message_id;
  END IF;

  RETURN QUERY
  SELECT message.*
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id
    AND message.id = target_message_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.file_attach_to_message(uuid, uuid, uuid, uuid, uuid[], jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_attach_to_message(uuid, uuid, uuid, uuid, uuid[], jsonb)
  TO service_role;
