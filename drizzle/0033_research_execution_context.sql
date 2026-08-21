CREATE FUNCTION public.research_execution_messages(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_run_id uuid,
  target_limit integer DEFAULT 200
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  resolved_request_message_id uuid;
  request_position bigint;
BEGIN
  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR target_run_id IS NULL
    OR target_limit IS NULL
    OR target_limit NOT BETWEEN 1 AND 200
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Research execution context request is invalid.';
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
      MESSAGE = 'Research execution context is not permitted.';
  END IF;

  SELECT run.request_message_id, message.position
  INTO resolved_request_message_id, request_position
  FROM public.generation_runs AS run
  INNER JOIN public.messages AS message
    ON message.workspace_id = run.workspace_id
    AND message.chat_id = run.chat_id
    AND message.id = run.request_message_id
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id
    AND run.initiated_by_actor_id = target_actor_id
    AND run.operation_type = 'research'
    AND run.request_message_id IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Research execution context was not found.';
  END IF;

  RETURN QUERY
  SELECT recent.*
  FROM (
    SELECT message.*
    FROM public.messages AS message
    INNER JOIN public.generation_runs AS run
      ON run.workspace_id = message.workspace_id
      AND run.chat_id = message.chat_id
      AND run.id = target_run_id
    WHERE message.workspace_id = target_workspace_id
      AND message.position <= request_position
      AND (message.status <> 'streaming' OR message.id = resolved_request_message_id)
    ORDER BY message.position DESC
    LIMIT target_limit
  ) AS recent
  ORDER BY recent.position ASC;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.research_execution_messages(uuid, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.research_execution_messages(uuid, uuid, uuid, integer)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
