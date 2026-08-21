ALTER TABLE "public"."run_events"
  ADD COLUMN "command_hash" text,
  ADD CONSTRAINT "run_events_command_hash_check"
    CHECK ("command_hash" IS NULL OR "command_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "run_events_producer_event_id_length_check"
    CHECK (
      "producer_event_id" IS NULL
      OR char_length("producer_event_id") BETWEEN 1 AND 200
    );
--> statement-breakpoint
ALTER TABLE "public"."generation_runs"
  ADD CONSTRAINT "generation_runs_checkpoint_size_check"
    CHECK (octet_length("checkpoint"::text) <= 1048576),
  ADD CONSTRAINT "generation_runs_usage_size_check"
    CHECK (octet_length("usage"::text) <= 65536),
  ADD CONSTRAINT "generation_runs_error_code_length_check"
    CHECK ("error_code" IS NULL OR char_length("error_code") BETWEEN 1 AND 120),
  ADD CONSTRAINT "generation_runs_error_message_length_check"
    CHECK ("error_message" IS NULL OR char_length("error_message") BETWEEN 1 AND 2000);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE public.run_events FROM service_role;
--> statement-breakpoint
CREATE FUNCTION "public"."run_read"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_run_id" uuid
)
RETURNS SETOF public.generation_runs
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
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT run.*
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."run_list_events"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_run_id" uuid,
  "target_after_sequence" bigint DEFAULT 0,
  "target_limit" integer DEFAULT 101
)
RETURNS SETOF public.run_events
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_after_sequence < 0 OR target_limit < 1 OR target_limit > 501 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Run event list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run access is not permitted.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.generation_runs AS run
    WHERE run.workspace_id = target_workspace_id
      AND run.id = target_run_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;

  RETURN QUERY
  SELECT event.*
  FROM public.run_events AS event
  WHERE event.workspace_id = target_workspace_id
    AND event.run_id = target_run_id
    AND event.sequence > target_after_sequence
  ORDER BY event.sequence ASC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."run_append_event"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_run_id" uuid,
  "proposed_event_id" uuid,
  "target_type" text,
  "target_producer" text,
  "target_producer_event_id" text,
  "target_attempt" integer,
  "target_trace_id" uuid DEFAULT NULL,
  "target_payload" jsonb DEFAULT '{}'::jsonb
)
RETURNS SETOF public.run_events
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_attempt integer;
  current_status text;
  next_sequence bigint;
  run_initiator uuid;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR target_run_id IS NULL OR proposed_event_id IS NULL
    OR target_type IS NULL OR target_producer IS NULL
    OR target_producer_event_id IS NULL OR target_attempt IS NULL
    OR target_payload IS NULL
    OR char_length(target_type) NOT BETWEEN 3 AND 120
    OR target_type !~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
    OR char_length(target_producer) NOT BETWEEN 1 AND 120
    OR target_producer !~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
    OR char_length(target_producer_event_id) NOT BETWEEN 1 AND 200
    OR target_attempt NOT BETWEEN 1 AND 100
    OR jsonb_typeof(target_payload) <> 'object'
    OR octet_length(target_payload::text) > 32768
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Run event is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run mutation is not permitted.';
  END IF;

  SELECT run.status, run.attempt, run.next_event_sequence, run.initiated_by_actor_id
  INTO current_status, current_attempt, next_sequence, run_initiator
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;
  IF run_initiator <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run mutation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT event.*
  FROM public.run_events AS event
  WHERE event.workspace_id = target_workspace_id
    AND event.run_id = target_run_id
    AND event.producer = target_producer
    AND event.producer_event_id = target_producer_event_id
    AND event.command_hash IS NULL
    AND event.type = target_type
    AND event.attempt = target_attempt
    AND event.trace_id IS NOT DISTINCT FROM target_trace_id
    AND event.payload = target_payload;
  IF FOUND THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1 FROM public.run_events AS event
    WHERE event.workspace_id = target_workspace_id
      AND event.run_id = target_run_id
      AND event.producer = target_producer
      AND event.producer_event_id = target_producer_event_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Run event conflicts with an existing command.';
  END IF;
  IF current_status NOT IN ('running', 'waiting')
    OR target_attempt <> current_attempt
    OR next_sequence < 1
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Run does not accept events in its current state.';
  END IF;

  INSERT INTO public.run_events (
    id, workspace_id, run_id, sequence, type, producer,
    producer_event_id, attempt, trace_id, payload, command_hash
  ) VALUES (
    proposed_event_id, target_workspace_id, target_run_id, next_sequence,
    target_type, target_producer, target_producer_event_id, target_attempt,
    target_trace_id, target_payload, NULL
  );
  UPDATE public.generation_runs AS run
  SET next_event_sequence = next_sequence + 1,
    updated_at = now()
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;

  RETURN QUERY
  SELECT event.* FROM public.run_events AS event
  WHERE event.workspace_id = target_workspace_id
    AND event.run_id = target_run_id
    AND event.id = proposed_event_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."run_transition"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_run_id" uuid,
  "proposed_event_id" uuid,
  "target_expected_status" text,
  "target_status" text,
  "target_type" text,
  "target_producer" text,
  "target_producer_event_id" text,
  "target_command_hash" text,
  "target_attempt" integer,
  "target_trace_id" uuid DEFAULT NULL,
  "target_payload" jsonb DEFAULT '{}'::jsonb,
  "target_checkpoint" jsonb DEFAULT NULL,
  "target_usage" jsonb DEFAULT NULL,
  "target_output_content" text DEFAULT NULL,
  "target_error_code" text DEFAULT NULL,
  "target_error_message" text DEFAULT NULL
)
RETURNS TABLE (
  "run_id" uuid,
  "run_status" text,
  "attempt" integer,
  "event_id" uuid,
  "event_sequence" bigint,
  "output_message_id" uuid,
  "output_message_status" text,
  "updated_at" timestamptz,
  "replayed" boolean
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_attempt integer;
  current_status text;
  next_sequence bigint;
  run_initiator uuid;
  run_output_message_id uuid;
  resolved_output_status text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR target_run_id IS NULL OR proposed_event_id IS NULL
    OR target_expected_status IS NULL OR target_status IS NULL
    OR target_type IS NULL OR target_producer IS NULL
    OR target_producer_event_id IS NULL OR target_command_hash IS NULL
    OR target_attempt IS NULL OR target_payload IS NULL
    OR target_expected_status NOT IN (
      'queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'expired'
    )
    OR target_status NOT IN (
      'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'expired'
    )
    OR char_length(target_type) NOT BETWEEN 3 AND 120
    OR target_type !~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
    OR char_length(target_producer) NOT BETWEEN 1 AND 120
    OR target_producer !~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
    OR char_length(target_producer_event_id) NOT BETWEEN 1 AND 200
    OR target_command_hash !~ '^[0-9a-f]{64}$'
    OR target_attempt NOT BETWEEN 1 AND 100
    OR jsonb_typeof(target_payload) <> 'object'
    OR octet_length(target_payload::text) > 32768
    OR (target_checkpoint IS NOT NULL AND (
      jsonb_typeof(target_checkpoint) <> 'object'
      OR octet_length(target_checkpoint::text) > 1048576
    ))
    OR (target_usage IS NOT NULL AND (
      jsonb_typeof(target_usage) <> 'object'
      OR octet_length(target_usage::text) > 65536
    ))
    OR (target_output_content IS NOT NULL AND octet_length(target_output_content) > 4194304)
    OR (target_error_code IS NOT NULL AND char_length(target_error_code) NOT BETWEEN 1 AND 120)
    OR (target_error_message IS NOT NULL AND char_length(target_error_message) NOT BETWEEN 1 AND 2000)
    OR (target_status IN ('failed', 'expired') AND target_error_code IS NULL)
    OR (target_status = 'succeeded' AND (target_error_code IS NOT NULL OR target_error_message IS NOT NULL))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Run transition is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run mutation is not permitted.';
  END IF;

  SELECT run.status, run.attempt, run.next_event_sequence,
    run.initiated_by_actor_id, run.output_message_id
  INTO current_status, current_attempt, next_sequence,
    run_initiator, run_output_message_id
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;
  IF run_initiator <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Run mutation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT run.id, run.status, run.attempt, event.id, event.sequence,
    run.output_message_id, message.status, run.updated_at, true
  FROM public.run_events AS event
  INNER JOIN public.generation_runs AS run
    ON run.workspace_id = event.workspace_id AND run.id = event.run_id
  LEFT JOIN public.messages AS message
    ON message.workspace_id = run.workspace_id
    AND message.chat_id = run.chat_id
    AND message.id = run.output_message_id
  WHERE event.workspace_id = target_workspace_id
    AND event.run_id = target_run_id
    AND event.producer = target_producer
    AND event.producer_event_id = target_producer_event_id
    AND event.command_hash = target_command_hash
    AND event.type = target_type
    AND event.attempt = target_attempt
    AND event.trace_id IS NOT DISTINCT FROM target_trace_id
    AND event.payload = target_payload;
  IF FOUND THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1 FROM public.run_events AS event
    WHERE event.workspace_id = target_workspace_id
      AND event.run_id = target_run_id
      AND event.producer = target_producer
      AND event.producer_event_id = target_producer_event_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Run transition conflicts with an existing command.';
  END IF;
  IF current_status <> target_expected_status
    OR current_status IN ('succeeded', 'failed', 'cancelled', 'expired')
    OR NOT (
      (current_status = 'queued' AND target_status IN ('running', 'failed', 'cancelled', 'expired'))
      OR (current_status = 'running' AND target_status IN ('waiting', 'succeeded', 'failed', 'cancelled'))
      OR (current_status = 'waiting' AND target_status IN ('running', 'succeeded', 'failed', 'cancelled', 'expired'))
    )
    OR (
      target_status = 'running'
      AND (target_attempt < GREATEST(current_attempt, 1) OR target_attempt > current_attempt + 1)
    )
    OR (
      target_status <> 'running'
      AND target_attempt <> GREATEST(current_attempt, 1)
    )
    OR next_sequence < 1
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Run state transition is invalid.';
  END IF;

  resolved_output_status := CASE target_status
    WHEN 'succeeded' THEN 'completed'
    WHEN 'failed' THEN 'failed'
    WHEN 'cancelled' THEN 'cancelled'
    WHEN 'expired' THEN 'cancelled'
    ELSE 'streaming'
  END;

  INSERT INTO public.run_events (
    id, workspace_id, run_id, sequence, type, producer,
    producer_event_id, attempt, trace_id, payload, command_hash
  ) VALUES (
    proposed_event_id, target_workspace_id, target_run_id, next_sequence,
    target_type, target_producer, target_producer_event_id, target_attempt,
    target_trace_id, target_payload, target_command_hash
  );

  IF run_output_message_id IS NOT NULL THEN
    UPDATE public.messages AS message
    SET status = resolved_output_status,
      content = COALESCE(target_output_content, message.content),
      error_code = CASE WHEN target_status IN ('failed', 'expired') THEN target_error_code ELSE NULL END,
      error_message = CASE WHEN target_status IN ('failed', 'expired') THEN target_error_message ELSE NULL END,
      completed_at = CASE
        WHEN target_status IN ('succeeded', 'failed', 'cancelled', 'expired') THEN now()
        ELSE NULL
      END,
      updated_at = now()
    WHERE message.workspace_id = target_workspace_id
      AND message.id = run_output_message_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Run output message is invalid.';
    END IF;
  END IF;

  UPDATE public.generation_runs AS run
  SET status = target_status,
    attempt = target_attempt,
    next_event_sequence = next_sequence + 1,
    checkpoint = COALESCE(target_checkpoint, run.checkpoint),
    usage = COALESCE(target_usage, run.usage),
    error_code = CASE WHEN target_status IN ('failed', 'expired') THEN target_error_code ELSE NULL END,
    error_message = CASE WHEN target_status IN ('failed', 'expired') THEN target_error_message ELSE NULL END,
    cancellation_requested_at = CASE
      WHEN target_status = 'cancelled' THEN COALESCE(run.cancellation_requested_at, now())
      ELSE run.cancellation_requested_at
    END,
    started_at = CASE
      WHEN target_status = 'running' THEN COALESCE(run.started_at, now())
      ELSE run.started_at
    END,
    terminal_at = CASE
      WHEN target_status IN ('succeeded', 'failed', 'cancelled', 'expired') THEN now()
      ELSE NULL
    END,
    updated_at = now()
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;

  RETURN QUERY
  SELECT run.id, run.status, run.attempt, event.id, event.sequence,
    run.output_message_id, message.status, run.updated_at, false
  FROM public.generation_runs AS run
  INNER JOIN public.run_events AS event
    ON event.workspace_id = run.workspace_id
    AND event.run_id = run.id
    AND event.id = proposed_event_id
  LEFT JOIN public.messages AS message
    ON message.workspace_id = run.workspace_id
    AND message.chat_id = run.chat_id
    AND message.id = run.output_message_id
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.run_read(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_list_events(uuid, uuid, uuid, bigint, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_append_event(uuid, uuid, uuid, uuid, text, text, text, integer, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_transition(uuid, uuid, uuid, uuid, text, text, text, text, text, text, integer, uuid, jsonb, jsonb, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.run_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.run_list_events(uuid, uuid, uuid, bigint, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.run_append_event(uuid, uuid, uuid, uuid, text, text, text, integer, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.run_transition(uuid, uuid, uuid, uuid, text, text, text, text, text, text, integer, uuid, jsonb, jsonb, jsonb, text, text, text) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
