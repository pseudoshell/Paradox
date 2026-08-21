BEGIN;

DO $w10_connector_tool_allowlist_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_session_id uuid;
  test_workspace_id uuid := '01900000-0000-7000-8000-000000009801';
  test_installation_id uuid := '01900000-0000-7000-8000-000000009802';
  first_hash text := repeat('a', 64);
  second_hash text := repeat('b', 64);
  result_count integer;
BEGIN
  SELECT session.user_id, session.id
  INTO target_auth_user_id, test_session_id
  FROM auth.sessions AS session
  JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
  ORDER BY session.updated_at DESC NULLS LAST
  LIMIT 1;

  SELECT id INTO test_actor_id
  FROM public.actors
  WHERE auth_user_id = target_auth_user_id
  LIMIT 1;

  IF target_auth_user_id IS NULL OR test_actor_id IS NULL OR test_session_id IS NULL THEN
    RAISE EXCEPTION 'No active auth session/actor available for connector tool acceptance';
  END IF;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
  VALUES (test_workspace_id, test_actor_id, 'organization', 'W10 Tool Acceptance');
  INSERT INTO public.memberships (workspace_id, actor_id, role, status)
  VALUES (test_workspace_id, test_actor_id, 'owner', 'active');
  INSERT INTO public.connector_catalog (
    id, display_name, description, category, auth_type, default_endpoint_url,
    allowed_capabilities, default_scopes
  ) VALUES (
    'w10-tool-fixture', 'W10 Tool Fixture', 'Rollback-only tool fixture',
    'testing', 'oauth', 'https://connector.example/mcp', '[]'::jsonb, '[]'::jsonb
  );
  INSERT INTO public.connector_installations (
    id, workspace_id, created_by_actor_id, catalog_id, status, auth_type,
    endpoint_url, catalog_config_version, selected_capabilities, configuration,
    idempotency_key, request_hash
  ) VALUES (
    test_installation_id, test_workspace_id, test_actor_id, 'w10-tool-fixture',
    'active', 'oauth', 'https://connector.example/mcp', 1, '[]'::jsonb,
    '{}'::jsonb, '01900000-0000-7000-8000-000000009803', repeat('c', 64)
  );

  PERFORM public.connector_tools_replace(
    test_workspace_id, test_actor_id, test_session_id, test_installation_id,
    jsonb_build_array(
      jsonb_build_object(
        'name', 'files.read', 'title', 'Read file', 'description', 'Reads metadata',
        'input_schema', '{"type":"object","additionalProperties":false}'::jsonb,
        'output_schema', NULL, 'annotations', '{"readOnlyHint":true}'::jsonb,
        'schema_hash', first_hash
      ),
      jsonb_build_object(
        'name', 'files.old', 'title', NULL, 'description', '',
        'input_schema', '{"type":"object","additionalProperties":false}'::jsonb,
        'output_schema', NULL, 'annotations', '{}'::jsonb,
        'schema_hash', second_hash
      )
    ),
    clock_timestamp()
  );

  SELECT count(*) INTO result_count
  FROM public.connector_tool_authorize(
    test_workspace_id, test_actor_id, test_session_id, test_installation_id,
    'files.read', first_hash
  );
  IF result_count <> 1 THEN
    RAISE EXCEPTION 'Exact tool/schema authorization failed';
  END IF;

  BEGIN
    PERFORM public.connector_tool_authorize(
      test_workspace_id, test_actor_id, test_session_id, test_installation_id,
      'files.read', second_hash
    );
    RAISE EXCEPTION 'Schema substitution was accepted';
  EXCEPTION WHEN SQLSTATE 'P0007' THEN NULL;
  END;
  BEGIN
    PERFORM public.connector_tools_replace(
      test_workspace_id, test_actor_id,
      '00000000-0000-4000-8000-000000000001'::uuid, test_installation_id,
      '[]'::jsonb, clock_timestamp()
    );
    RAISE EXCEPTION 'Session substitution was accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;

  PERFORM public.connector_tools_replace(
    test_workspace_id, test_actor_id, test_session_id, test_installation_id,
    jsonb_build_array(
      jsonb_build_object(
        'name', 'files.read', 'title', 'Read file', 'description', 'Updated',
        'input_schema', '{"type":"object","additionalProperties":false}'::jsonb,
        'output_schema', NULL, 'annotations', '{"readOnlyHint":true}'::jsonb,
        'schema_hash', first_hash
      )
    ),
    clock_timestamp()
  );

  SELECT count(*) INTO result_count
  FROM public.connector_tool_list(test_workspace_id, test_actor_id, test_installation_id);
  IF result_count <> 1 OR EXISTS (
    SELECT 1 FROM public.connector_tools
    WHERE workspace_id = test_workspace_id
      AND installation_id = test_installation_id
      AND name = 'files.old'
  ) THEN
    RAISE EXCEPTION 'Atomic allowlist replacement did not remove stale tools';
  END IF;
END
$w10_connector_tool_allowlist_acceptance$;

ROLLBACK;
