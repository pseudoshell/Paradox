CREATE OR REPLACE FUNCTION "public"."chat_submit"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "proposed_request_message_id" uuid,
  "proposed_output_message_id" uuid,
  "proposed_run_id" uuid,
  "proposed_event_id" uuid,
  "target_idempotency_key" text,
  "target_request_hash" text,
  "target_provider" text,
  "target_model_id" text,
  "target_content" text,
  "target_attachment_descriptors" jsonb DEFAULT '[]'::jsonb
)
RETURNS TABLE (
  "request_message_id" uuid,
  "request_message_position" bigint,
  "output_message_id" uuid,
  "output_message_position" bigint,
  "run_id" uuid,
  "run_status" text,
  "initial_event_id" uuid,
  "initial_event_sequence" bigint,
  "created_at" timestamptz,
  "replayed" boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  chat_model_id text;
  existing_run public.generation_runs%ROWTYPE;
  inserted_run_id uuid;
  next_position bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat submission is not permitted.';
  END IF;

  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR target_chat_id IS NULL
    OR proposed_request_message_id IS NULL
    OR proposed_output_message_id IS NULL
    OR proposed_run_id IS NULL
    OR proposed_event_id IS NULL
    OR target_idempotency_key IS NULL
    OR target_request_hash IS NULL
    OR target_provider IS NULL
    OR target_model_id IS NULL
    OR target_content IS NULL
    OR target_attachment_descriptors IS NULL
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR char_length(target_provider) NOT BETWEEN 1 AND 120
    OR target_provider !~ '^[a-z0-9][a-z0-9._-]*$'
    OR char_length(target_model_id) NOT BETWEEN 1 AND 200
    OR octet_length(target_content) > 4194304
    OR jsonb_typeof(target_attachment_descriptors) <> 'array'
    OR jsonb_array_length(target_attachment_descriptors) > 64
    OR octet_length(target_attachment_descriptors::text) > 65536
    OR (target_content = '' AND target_attachment_descriptors = '[]'::jsonb)
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Chat submission is invalid.';
  END IF;

  SELECT chat.model_id
  INTO chat_model_id
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  SELECT run.*
  INTO existing_run
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.initiated_by_actor_id = target_actor_id
    AND run.operation_type = 'chat'
    AND run.idempotency_key = target_idempotency_key;

  IF FOUND THEN
    IF existing_run.chat_id <> target_chat_id
      OR existing_run.request_hash <> target_request_hash
      OR existing_run.provider IS DISTINCT FROM target_provider
      OR existing_run.model_id IS DISTINCT FROM target_model_id
    THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Chat submission conflicts with an existing command.';
    END IF;

    RETURN QUERY
    SELECT request_message.id, request_message.position,
      output_message.id, output_message.position,
      run.id, run.status, event.id, event.sequence, run.created_at, true
    FROM public.generation_runs AS run
    INNER JOIN public.messages AS request_message
      ON request_message.workspace_id = run.workspace_id
      AND request_message.chat_id = run.chat_id
      AND request_message.id = run.request_message_id
    INNER JOIN public.messages AS output_message
      ON output_message.workspace_id = run.workspace_id
      AND output_message.chat_id = run.chat_id
      AND output_message.id = run.output_message_id
    INNER JOIN public.run_events AS event
      ON event.workspace_id = run.workspace_id
      AND event.run_id = run.id
      AND event.sequence = 1
    WHERE run.workspace_id = target_workspace_id
      AND run.id = existing_run.id
      AND request_message.role = 'user'
      AND request_message.status = 'accepted'
      AND request_message.author_actor_id = target_actor_id
      AND request_message.content = target_content
      AND request_message.attachment_descriptors = target_attachment_descriptors
      AND output_message.role = 'assistant'
      AND event.type = 'run.queued'
      AND event.producer = 'paradox.chat';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Chat submission state is invalid.';
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.generation_runs (
    id, workspace_id, chat_id, initiated_by_actor_id, operation_type, status,
    idempotency_key, request_hash, provider, model_id, next_event_sequence
  ) VALUES (
    proposed_run_id, target_workspace_id, target_chat_id, target_actor_id,
    'chat', 'queued', target_idempotency_key, target_request_hash,
    target_provider, target_model_id, 2
  )
  ON CONFLICT (workspace_id, initiated_by_actor_id, operation_type, idempotency_key)
  DO NOTHING
  RETURNING generation_runs.id INTO inserted_run_id;

  IF inserted_run_id IS NULL THEN
    SELECT run.*
    INTO existing_run
    FROM public.generation_runs AS run
    WHERE run.workspace_id = target_workspace_id
      AND run.initiated_by_actor_id = target_actor_id
      AND run.operation_type = 'chat'
      AND run.idempotency_key = target_idempotency_key;

    IF NOT FOUND
      OR existing_run.chat_id <> target_chat_id
      OR existing_run.request_hash <> target_request_hash
      OR existing_run.provider IS DISTINCT FROM target_provider
      OR existing_run.model_id IS DISTINCT FROM target_model_id
    THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Chat submission conflicts with an existing command.';
    END IF;

    RETURN QUERY
    SELECT request_message.id, request_message.position,
      output_message.id, output_message.position,
      run.id, run.status, event.id, event.sequence, run.created_at, true
    FROM public.generation_runs AS run
    INNER JOIN public.messages AS request_message
      ON request_message.workspace_id = run.workspace_id
      AND request_message.chat_id = run.chat_id
      AND request_message.id = run.request_message_id
    INNER JOIN public.messages AS output_message
      ON output_message.workspace_id = run.workspace_id
      AND output_message.chat_id = run.chat_id
      AND output_message.id = run.output_message_id
    INNER JOIN public.run_events AS event
      ON event.workspace_id = run.workspace_id
      AND event.run_id = run.id
      AND event.sequence = 1
    WHERE run.workspace_id = target_workspace_id
      AND run.id = existing_run.id
      AND request_message.role = 'user'
      AND request_message.status = 'accepted'
      AND request_message.author_actor_id = target_actor_id
      AND request_message.content = target_content
      AND request_message.attachment_descriptors = target_attachment_descriptors
      AND output_message.role = 'assistant'
      AND event.type = 'run.queued'
      AND event.producer = 'paradox.chat';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Chat submission state is invalid.';
    END IF;
    RETURN;
  END IF;

  SELECT COALESCE(MAX(message.position), -1) + 1
  INTO next_position
  FROM public.messages AS message
  WHERE message.workspace_id = target_workspace_id
    AND message.chat_id = target_chat_id;

  INSERT INTO public.messages (
    id, workspace_id, chat_id, author_actor_id, position, role, status,
    content, attachment_descriptors, source_descriptors, model_id
  ) VALUES
    (
      proposed_request_message_id, target_workspace_id, target_chat_id,
      target_actor_id, next_position, 'user', 'accepted', target_content,
      target_attachment_descriptors, '[]'::jsonb, NULL
    ),
    (
      proposed_output_message_id, target_workspace_id, target_chat_id,
      NULL, next_position + 1, 'assistant', 'streaming', '', '[]'::jsonb,
      '[]'::jsonb, target_model_id
    );

  UPDATE public.generation_runs AS run
  SET request_message_id = proposed_request_message_id,
    output_message_id = proposed_output_message_id
  WHERE run.workspace_id = target_workspace_id
    AND run.id = proposed_run_id;

  INSERT INTO public.run_events (
    id, workspace_id, run_id, sequence, type, producer, producer_event_id,
    payload
  ) VALUES (
    proposed_event_id, target_workspace_id, proposed_run_id, 1, 'run.queued',
    'paradox.chat', 'submission.accepted',
    jsonb_build_object(
      'chatId', target_chat_id,
      'requestMessageId', proposed_request_message_id,
      'outputMessageId', proposed_output_message_id
    )
  );

  UPDATE public.chats AS chat
  SET updated_at = now()
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id;

  RETURN QUERY
  SELECT proposed_request_message_id, next_position,
    proposed_output_message_id, next_position + 1,
    run.id, run.status, proposed_event_id, 1::bigint, run.created_at, false
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = proposed_run_id;
END;
$$;
--> statement-breakpoint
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
    error_message, completed_at, created_at, updated_at, model_id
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
    message.updated_at,
    message.model_id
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
REVOKE ALL ON FUNCTION public.chat_submit(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_submit(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.chat_branch(uuid, uuid, uuid, uuid, bigint, text, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_branch(uuid, uuid, uuid, uuid, bigint, text, uuid[])
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
