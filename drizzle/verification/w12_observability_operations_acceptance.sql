BEGIN;

DO $w12_observability_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_workspace_id uuid := '01900000-0000-7000-8000-000000009003';
  workspace_check_id uuid;
  audit_count integer;
BEGIN
  SELECT id INTO target_auth_user_id FROM auth.users LIMIT 1;
  SELECT id INTO test_actor_id FROM public.actors WHERE auth_user_id = target_auth_user_id LIMIT 1;

  IF target_auth_user_id IS NULL OR test_actor_id IS NULL THEN
    SELECT id INTO test_actor_id FROM public.actors LIMIT 1;
    IF test_actor_id IS NULL THEN
      SELECT owner_actor_id INTO test_actor_id FROM public.workspaces LIMIT 1;
    END IF;
  END IF;

  -- 1. Verify health probe database query path
  SELECT id INTO workspace_check_id FROM public.workspaces LIMIT 1;
  IF workspace_check_id IS NULL THEN
    -- If empty, create temporary test fixture
    IF test_actor_id IS NOT NULL THEN
      INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
      VALUES (test_workspace_id, test_actor_id, 'personal', 'W12 Health Probe Workspace');
    END IF;
  END IF;

  -- 2. Verify audit logs query index performance
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'security_audit_logs'
      AND indexname = 'security_audit_logs_workspace_created_idx'
  ) THEN
    RAISE EXCEPTION 'Missing index security_audit_logs_workspace_created_idx';
  END IF;

  -- 3. Verify RLS is active on all observability and audit log tables
  IF NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'security_audit_logs' AND rowsecurity = true
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on security_audit_logs';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'rate_limit_counters' AND rowsecurity = true
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on rate_limit_counters';
  END IF;

  RAISE NOTICE 'W12 Observability & Operations Acceptance Suite completed successfully';
END
$w12_observability_acceptance$;

ROLLBACK;
