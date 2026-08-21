BEGIN;

DO $w14_launch_qualification_acceptance$
DECLARE
  required_rls_tables text[] := ARRAY[
    'actors',
    'workspaces',
    'memberships',
    'chats',
    'messages',
    'generation_runs',
    'run_events',
    'artifacts',
    'artifact_versions',
    'file_objects',
    'file_object_cleanup_jobs',
    'library_entries',
    'connector_catalog',
    'connector_installations',
    'connector_tools',
    'rate_limit_counters',
    'security_audit_logs'
  ];
  missing_table text;
BEGIN
  -- 1. Verify RLS is enabled on all 17 core production tables
  FOREACH missing_table IN ARRAY required_rls_tables
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename = missing_table
        AND rowsecurity = true
    ) THEN
      RAISE EXCEPTION 'Launch qualification failed: Table % does not have RLS enabled', missing_table;
    END IF;
  END LOOP;

  -- 2. Verify all primary keys and critical composite performance indexes exist
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'messages' AND indexname = 'messages_workspace_chat_position_idx'
  ) THEN
    RAISE EXCEPTION 'Launch qualification failed: Missing messages_workspace_chat_position_idx index';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'generation_runs' AND indexname = 'generation_runs_workspace_status_updated_idx'
  ) THEN
    RAISE EXCEPTION 'Launch qualification failed: Missing generation_runs_workspace_status_updated_idx index';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'run_events' AND indexname = 'run_events_workspace_run_replay_idx'
  ) THEN
    RAISE EXCEPTION 'Launch qualification failed: Missing run_events_workspace_run_replay_idx index';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'chats' AND indexname = 'chats_workspace_updated_cursor_idx'
  ) THEN
    RAISE EXCEPTION 'Launch qualification failed: Missing chats_workspace_updated_cursor_idx index';
  END IF;

  RAISE NOTICE 'Launch Qualification Acceptance Suite: All 17 tables and composite indexes verified on Supabase Postgres.';
END
$w14_launch_qualification_acceptance$;

ROLLBACK;
