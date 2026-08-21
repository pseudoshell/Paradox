CREATE OR REPLACE FUNCTION public.research_claim_workflow(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_run_id uuid,
  target_attempt integer,
  target_workflow_execution_id text
)
RETURNS SETOF public.generation_runs
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  claimed_run public.generation_runs%ROWTYPE;
BEGIN
  IF target_workspace_id IS NULL
    OR target_actor_id IS NULL
    OR target_run_id IS NULL
    OR target_attempt IS NULL
    OR target_attempt NOT BETWEEN 1 AND 100
    OR target_workflow_execution_id IS NULL
    OR target_workflow_execution_id !~ '^run_[A-Za-z0-9_-]{1,200}$'
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Research workflow claim is invalid.';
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
      MESSAGE = 'Research workflow claim is not permitted.';
  END IF;

  SELECT run.*
  INTO claimed_run
  FROM public.generation_runs AS run
  WHERE run.workspace_id = target_workspace_id
    AND run.id = target_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Run was not found.';
  END IF;

  IF claimed_run.initiated_by_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Research workflow claim is not permitted.';
  END IF;

  IF claimed_run.operation_type <> 'research'
    OR target_attempt <> GREATEST(claimed_run.attempt, 1)
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0004',
      MESSAGE = 'Research workflow claim does not match the run.';
  END IF;

  IF claimed_run.workflow_execution_id IS NULL THEN
    IF claimed_run.status <> 'queued' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0004',
        MESSAGE = 'Research workflow cannot be claimed in its current state.';
    END IF;

    UPDATE public.generation_runs AS run
    SET workflow_execution_id = target_workflow_execution_id,
        updated_at = now()
    WHERE run.workspace_id = target_workspace_id
      AND run.id = target_run_id
    RETURNING run.* INTO claimed_run;
  ELSIF claimed_run.workflow_execution_id <> target_workflow_execution_id THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      MESSAGE = 'Research workflow is already claimed.';
  END IF;

  -- A reservation is attempt zero until its first guarded start transition.
  -- Return the normalized worker attempt without mutating the ledger early.
  claimed_run.attempt := target_attempt;
  RETURN NEXT claimed_run;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.research_claim_workflow(uuid, uuid, uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.research_claim_workflow(uuid, uuid, uuid, integer, text)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
