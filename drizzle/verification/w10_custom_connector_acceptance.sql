BEGIN;

DO $w10_custom_connector_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_session_id uuid;
  owner_workspace_id uuid := '01900000-0000-7000-8000-00000000a001';
  other_workspace_id uuid := '01900000-0000-7000-8000-00000000a002';
  public_installation_id uuid := '01900000-0000-7000-8000-00000000a003';
  api_installation_id uuid := '01900000-0000-7000-8000-00000000a004';
  credential_id uuid := '01900000-0000-7000-8000-00000000a005';
  result_count integer;
BEGIN
  SELECT session.user_id, session.id
  INTO target_auth_user_id, test_session_id
  FROM auth.sessions AS session
  JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
  ORDER BY session.updated_at DESC NULLS LAST
  LIMIT 1;
  SELECT actor.id INTO test_actor_id FROM public.actors AS actor
  WHERE actor.auth_user_id = target_auth_user_id LIMIT 1;
  IF test_actor_id IS NULL OR test_session_id IS NULL THEN
    RAISE EXCEPTION 'No active actor/session available for custom connector acceptance';
  END IF;

  INSERT INTO public.workspaces(id, owner_actor_id, kind, name) VALUES
    (owner_workspace_id, test_actor_id, 'organization', 'Custom Connector Owner'),
    (other_workspace_id, test_actor_id, 'organization', 'Custom Connector Other');
  INSERT INTO public.memberships(workspace_id, actor_id, role, status) VALUES
    (owner_workspace_id, test_actor_id, 'owner', 'active'),
    (other_workspace_id, test_actor_id, 'owner', 'active');

  PERFORM public.connector_register_custom(
    owner_workspace_id, test_actor_id,
    'custom_00000000000000000000000000000001', public_installation_id,
    NULL, NULL, '01900000-0000-7000-8000-00000000a011', repeat('1', 64),
    'Public Custom', 'Rollback-only public connector',
    'https://public.example/mcp', 'none', '[]'::jsonb,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
  );

  SELECT count(*) INTO result_count FROM public.connector_catalog_list(
    owner_workspace_id, test_actor_id, NULL, 100
  ) WHERE id = 'custom_00000000000000000000000000000001';
  IF result_count <> 1 THEN RAISE EXCEPTION 'Owner catalog listing failed'; END IF;
  SELECT count(*) INTO result_count FROM public.connector_catalog_list(
    other_workspace_id, test_actor_id, NULL, 100
  ) WHERE id = 'custom_00000000000000000000000000000001';
  IF result_count <> 0 THEN RAISE EXCEPTION 'Cross-tenant catalog listing succeeded'; END IF;

  BEGIN
    INSERT INTO public.connector_installations(
      id, workspace_id, created_by_actor_id, catalog_id, status, auth_type,
      endpoint_url, catalog_config_version, idempotency_key, request_hash
    ) VALUES (
      '01900000-0000-7000-8000-00000000a012', other_workspace_id,
      test_actor_id, 'custom_00000000000000000000000000000001',
      'pending', 'none', 'https://public.example/mcp', 1,
      '01900000-0000-7000-8000-00000000a013', repeat('2', 64)
    );
    RAISE EXCEPTION 'Cross-tenant custom catalog reference succeeded';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;

  PERFORM public.connector_register_custom(
    owner_workspace_id, test_actor_id,
    'custom_00000000000000000000000000000002', api_installation_id,
    credential_id, '01900000-0000-7000-8000-00000000a006',
    '01900000-0000-7000-8000-00000000a014', repeat('3', 64),
    'API Custom', 'Rollback-only API-key connector',
    'https://api.example/mcp', 'api-key', '[]'::jsonb,
    '••••test', 1, 'A256GCM', 'v1', repeat('a', 32),
    repeat('b', 16), repeat('c', 16), repeat('d', 32),
    repeat('e', 16), repeat('f', 16)
  );
  IF NOT EXISTS (
    SELECT 1 FROM private.credentials AS credential
    WHERE credential.workspace_id = owner_workspace_id
      AND credential.id = credential_id
      AND credential.provider = 'custom_00000000000000000000000000000002'
      AND credential.purpose = 'connector-api-key'
  ) THEN RAISE EXCEPTION 'Atomic custom credential creation failed'; END IF;

  PERFORM public.connector_tools_replace(
    owner_workspace_id, test_actor_id, test_session_id, api_installation_id,
    jsonb_build_array(jsonb_build_object(
      'name', 'health.echo', 'title', 'Echo', 'description', 'Echoes input',
      'input_schema', '{"type":"object","additionalProperties":false}'::jsonb,
      'output_schema', NULL, 'annotations', '{}'::jsonb,
      'schema_hash', repeat('4', 64)
    )), clock_timestamp()
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.connector_installations AS installation
    WHERE installation.id = api_installation_id
      AND installation.workspace_id = owner_workspace_id
      AND installation.status = 'active'
  ) THEN RAISE EXCEPTION 'API-key connector did not activate after tool sync'; END IF;

  IF has_function_privilege('anon',
    'public.connector_register_custom(uuid,uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,jsonb,text,integer,text,text,text,text,text,text,text,text)',
    'EXECUTE') OR has_function_privilege('authenticated',
    'public.connector_register_custom(uuid,uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,jsonb,text,integer,text,text,text,text,text,text,text,text)',
    'EXECUTE')
  THEN RAISE EXCEPTION 'Browser role can execute custom registration RPC'; END IF;
END
$w10_custom_connector_acceptance$;

ROLLBACK;
