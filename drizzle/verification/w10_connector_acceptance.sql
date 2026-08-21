BEGIN;

DO $w10_connector_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_workspace_id uuid := '01900000-0000-7000-8000-000000007001';
  test_install_id uuid := '01900000-0000-7000-8000-000000007002';
  test_catalog_id text := 'github';
  install_record record;
  read_record record;
  catalog_count integer;
BEGIN
  SELECT id INTO target_auth_user_id FROM auth.users LIMIT 1;
  SELECT id INTO test_actor_id FROM public.actors WHERE auth_user_id = target_auth_user_id LIMIT 1;

  IF target_auth_user_id IS NULL OR test_actor_id IS NULL THEN
    RAISE EXCEPTION 'No auth user/actor available for verification fixture';
  END IF;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
  VALUES (test_workspace_id, test_actor_id, 'organization', 'W10 Acceptance Workspace');

  INSERT INTO public.memberships (workspace_id, actor_id, role, status)
  VALUES (test_workspace_id, test_actor_id, 'owner', 'active');

  -- Verify connector catalog table query
  SELECT count(*) INTO catalog_count FROM public.connector_catalog;
  IF catalog_count IS NULL THEN
    RAISE EXCEPTION 'Connector catalog count failed';
  END IF;

  IF private.connector_configuration_is_safe(
    '{"appearance":{"theme":"dark"},"region":"us"}'::jsonb
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Safe connector metadata was rejected';
  END IF;

  IF private.connector_configuration_is_safe(
    '{"nested":{"access_token":"must-not-be-stored"}}'::jsonb
  ) IS NOT FALSE THEN
    RAISE EXCEPTION 'Sensitive connector configuration was accepted';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.connector_installations'::regclass
      AND conname = 'connector_installations_configuration_no_secrets_check'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Connector secret configuration constraint is missing';
  END IF;

  -- Test Database RPC connector_installation_list
  PERFORM count(*) FROM public.connector_installation_list(
    target_workspace_id => test_workspace_id,
    target_actor_id => test_actor_id,
    target_cursor_id => NULL,
    target_cursor_updated_at => NULL,
    target_limit => 10
  );

  RAISE NOTICE 'W10 Connector Acceptance Verification completed successfully';
END
$w10_connector_acceptance$;

ROLLBACK;
