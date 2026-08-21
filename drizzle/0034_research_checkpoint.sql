CREATE FUNCTION public.research_checkpoint(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_run_id uuid,
  proposed_event_id uuid,
  target_attempt integer,
  target_producer_event_id text,
  target_command_hash text,
  target_payload jsonb,
  target_checkpoint jsonb
)
RETURNS SETOF public.generation_runs
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_attempt integer;
  current_sequence bigint;
  current_status text;
  run_initiator uuid;
BEGIN
  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR target_run_id IS NULL
    OR proposed_event_id IS NULL
    OR target_attempt IS NULL
    OR target_attempt NOT BETWEEN 1 AND 100
    OR target_producer_event_id IS NULL
    OR char_length(target_producer_event_id) NOT BETWEEN 1 AND 200
    OR target_command_hash IS NULL
    OR target_command_hash !~ '^[0-9a-f]{64}$'
    OR target_payload IS NULL
    OR jsonb_typeof(target_payload) IS DISTINCT FROM 'object'
    OR octet_length(target_payload::text) > 32768
    OR target_checkpoint IS NULL
    OR jsonb_typeof(target_checkpoint) IS DISTINCT FROM 'object'
    OR octet_length(target_checkpoint::text) > 1048576
    OR target_checkpoint->>'version' IS DISTINCT FROM '1'
    OR target_checkpoint->>'phase' IS NULL
    OR target_checkpoint->>'phase' NOT IN ('planned', 'researched')
    OR jsonb_typeof(target_checkpoint->'plan') IS DISTINCT FROM 'object'
    OR jsonb_typeof(target_checkpoint->'output') IS DISTINCT FROM 'string'
    OR octet_length(target_checkpoint->>'output') > 524288
    OR jsonb_typeof(target_checkpoint->'deltaOrdinal') IS DISTINCT FROM 'number'
    OR target_checkpoint->>'deltaOrdinal' IS NULL
    OR target_checkpoint->>'deltaOrdinal' !~ '^[0-9]{1,6}$'
    OR (
      target_checkpoint->>'phase' = 'researched'
      AND jsonb_typeof(target_checkpoint->'execution') IS DISTINCT FROM 'object'
    )
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Research checkpoint is invalid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Research checkpoint is not permitted.';
  END IF;

  SELECT run.status, run.attempt, run.next_event_sequence,
    run.initiated_by_actor_id
  INTO current_status, current_attempt, current_sequence, run_initiator
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id
    AND run.operation_type = 'research'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;
  IF run_initiator <> target_actor_id THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Research checkpoint is not permitted.';
  END IF;

  RETURN QUERY
  SELECT run.*
  FROM public.run_events AS event
  INNER JOIN public.generation_runs AS run
    ON run.workspace_id = event.workspace_id
    AND run.id = event.run_id
  WHERE event.workspace_id = target_workspace_id
    AND event.run_id = target_run_id
    AND event.producer = 'paradox.research.worker'
    AND event.producer_event_id = target_producer_event_id
    AND event.command_hash = target_command_hash
    AND event.type = 'run.progress'
    AND event.attempt = target_attempt
    AND event.payload = target_payload;
  IF FOUND THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1
    FROM public.run_events AS event
    WHERE event.workspace_id = target_workspace_id
      AND event.run_id = target_run_id
      AND event.producer = 'paradox.research.worker'
      AND event.producer_event_id = target_producer_event_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'Research checkpoint conflicts with an existing command.';
  END IF;

  IF current_status <> 'running'
    OR current_attempt <> target_attempt
    OR current_sequence < 1
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0004',
      MESSAGE = 'Research checkpoint state is invalid.';
  END IF;

  INSERT INTO public.run_events (
    id, workspace_id, run_id, sequence, type, producer,
    producer_event_id, attempt, payload, command_hash
  ) VALUES (
    proposed_event_id, target_workspace_id, target_run_id, current_sequence,
    'run.progress', 'paradox.research.worker', target_producer_event_id,
    target_attempt, target_payload, target_command_hash
  );

  UPDATE public.generation_runs AS run
  SET checkpoint = target_checkpoint,
      next_event_sequence = current_sequence + 1,
      updated_at = now()
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;

  RETURN QUERY
  SELECT run.*
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.research_checkpoint(
  uuid, uuid, uuid, uuid, integer, text, text, jsonb, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.research_checkpoint(
  uuid, uuid, uuid, uuid, integer, text, text, jsonb, jsonb
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
