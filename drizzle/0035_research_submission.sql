ALTER TABLE public.generation_runs
  ADD COLUMN credential_source text NOT NULL DEFAULT 'platform',
  ADD COLUMN credential_id uuid,
  ADD CONSTRAINT generation_runs_credential_source_check
    CHECK (credential_source IN ('platform', 'byok')),
  ADD CONSTRAINT generation_runs_credential_binding_check
    CHECK (
      (credential_source = 'platform' AND credential_id IS NULL)
      OR (credential_source = 'byok' AND credential_id IS NOT NULL)
    ),
  ADD CONSTRAINT generation_runs_workspace_credential_fk
    FOREIGN KEY (workspace_id, credential_id)
    REFERENCES private.credentials (workspace_id, id)
    ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX generation_runs_workspace_credential_idx
  ON public.generation_runs (workspace_id, credential_id)
  WHERE credential_id IS NOT NULL;
--> statement-breakpoint
CREATE FUNCTION public.research_submit(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_chat_id uuid,
  proposed_request_message_id uuid,
  proposed_output_message_id uuid,
  proposed_run_id uuid,
  proposed_event_id uuid,
  target_idempotency_key text,
  target_request_hash text,
  target_provider text,
  target_model_id text,
  target_content text,
  target_attachment_descriptors jsonb,
  target_credential_source text,
  target_credential_id uuid
)
RETURNS TABLE (
  request_message_id uuid,
  request_message_position bigint,
  output_message_id uuid,
  output_message_position bigint,
  run_id uuid,
  run_status text,
  initial_event_id uuid,
  initial_event_sequence bigint,
  created_at timestamptz,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  existing_run public.generation_runs%ROWTYPE;
  submission record;
BEGIN
  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR target_chat_id IS NULL
    OR target_credential_source IS NULL
    OR target_credential_source NOT IN ('platform', 'byok')
    OR (target_credential_source = 'platform' AND target_credential_id IS NOT NULL)
    OR (target_credential_source = 'byok' AND target_credential_id IS NULL)
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Research submission is invalid.';
  END IF;

  -- Serialize all turn reservations for this chat before checking replay state.
  PERFORM 1
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  IF target_credential_source = 'byok' AND NOT EXISTS (
    SELECT 1
    FROM private.credentials AS credential
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = target_credential_id
      AND credential.purpose = 'model-provider-key'
      AND credential.provider = target_provider
      AND credential.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Research credential binding is not permitted.';
  END IF;

  SELECT run.*
  INTO existing_run
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.initiated_by_actor_id = target_actor_id
    AND run.operation_type = 'research'
    AND run.idempotency_key = target_idempotency_key;

  IF FOUND THEN
    IF existing_run.chat_id <> target_chat_id
      OR existing_run.request_hash <> target_request_hash
      OR existing_run.provider IS DISTINCT FROM target_provider
      OR existing_run.model_id IS DISTINCT FROM target_model_id
      OR existing_run.credential_source <> target_credential_source
      OR existing_run.credential_id IS DISTINCT FROM target_credential_id
    THEN
      RAISE EXCEPTION USING
        ERRCODE = '23505',
        MESSAGE = 'Research submission conflicts with an existing command.';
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
      RAISE EXCEPTION USING
        ERRCODE = 'P0004',
        MESSAGE = 'Research submission state is invalid.';
    END IF;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.generation_runs AS run
    WHERE run.workspace_id = target_workspace_id
      AND run.initiated_by_actor_id = target_actor_id
      AND run.operation_type = 'chat'
      AND run.idempotency_key = target_idempotency_key
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'Research submission conflicts with an existing command.';
  END IF;

  SELECT * INTO STRICT submission
  FROM public.chat_submit(
    target_workspace_id,
    target_actor_id,
    target_chat_id,
    proposed_request_message_id,
    proposed_output_message_id,
    proposed_run_id,
    proposed_event_id,
    target_idempotency_key,
    target_request_hash,
    target_provider,
    target_model_id,
    target_content,
    target_attachment_descriptors
  );

  UPDATE public.generation_runs AS run
  SET operation_type = 'research',
      credential_source = target_credential_source,
      credential_id = target_credential_id
  WHERE run.workspace_id = target_workspace_id
    AND run.id = submission.run_id
    AND run.operation_type = 'chat';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0004',
      MESSAGE = 'Research submission state is invalid.';
  END IF;

  RETURN QUERY SELECT
    submission.request_message_id,
    submission.request_message_position,
    submission.output_message_id,
    submission.output_message_position,
    submission.run_id,
    submission.run_status,
    submission.initial_event_id,
    submission.initial_event_sequence,
    submission.created_at,
    false;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.research_submit(
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text,
  jsonb, text, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.research_submit(
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text,
  jsonb, text, uuid
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
