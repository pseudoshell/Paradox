BEGIN;

DO $w10_connector_lifecycle_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_session_id uuid;
  owner_workspace_id uuid := '01900000-0000-7000-8000-00000000b001';
  other_workspace_id uuid := '01900000-0000-7000-8000-00000000b002';
  test_installation_id uuid := '01900000-0000-7000-8000-00000000b003';
  installation_record record;
BEGIN
  SELECT session.user_id, session.id
  INTO target_auth_user_id, test_session_id
  FROM auth.sessions AS session
  JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
  ORDER BY session.updated_at DESC NULLS LAST
  LIMIT 1;

  SELECT actor.id INTO test_actor_id
  FROM public.actors AS actor
  WHERE actor.auth_user_id = target_auth_user_id
  LIMIT 1;

  IF test_actor_id IS NULL OR test_session_id IS NULL THEN
    RAISE EXCEPTION 'No active actor/session available for connector lifecycle acceptance';
  END IF;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name) VALUES
    (owner_workspace_id, test_actor_id, 'organization', 'W10 Lifecycle Owner'),
    (other_workspace_id, test_actor_id, 'organization', 'W10 Lifecycle Other');
  INSERT INTO public.memberships (workspace_id, actor_id, role, status) VALUES
    (owner_workspace_id, test_actor_id, 'owner', 'active'),
    (other_workspace_id, test_actor_id, 'owner', 'active');
  INSERT INTO public.connector_catalog (
    id, display_name, description, category, auth_type, default_endpoint_url,
    allowed_capabilities, default_scopes
  ) VALUES (
    'w10-lifecycle-fixture', 'W10 Lifecycle Fixture',
    'Rollback-only lifecycle fixture', 'testing', 'oauth',
    'https://lifecycle.example/mcp', '[]'::jsonb, '[]'::jsonb
  );
  INSERT INTO public.connector_installations (
    id, workspace_id, created_by_actor_id, catalog_id, status, auth_type,
    endpoint_url, catalog_config_version, selected_capabilities, configuration,
    idempotency_key, request_hash
  ) VALUES (
    test_installation_id, owner_workspace_id, test_actor_id,
    'w10-lifecycle-fixture', 'active', 'oauth',
    'https://lifecycle.example/mcp', 1, '[]'::jsonb, '{}'::jsonb,
    '01900000-0000-7000-8000-00000000b004', repeat('5', 64)
  );

  PERFORM public.connector_tools_replace(
    owner_workspace_id, test_actor_id, test_session_id, test_installation_id,
    jsonb_build_array(jsonb_build_object(
      'name', 'health.echo', 'title', 'Echo', 'description', 'Echoes input',
      'input_schema', '{"type":"object","additionalProperties":false}'::jsonb,
      'output_schema', NULL, 'annotations', '{}'::jsonb,
      'schema_hash', repeat('6', 64)
    )), clock_timestamp()
  );

  SELECT * INTO installation_record FROM public.connector_health_record(
    owner_workspace_id, test_actor_id, test_installation_id, 2, false,
    clock_timestamp()
  );
  IF installation_record.status <> 'degraded'
    OR installation_record.revision <> 3
    OR installation_record.failure_code <> 'MCP_HEALTH_UNAVAILABLE'
    OR installation_record.failure_summary <>
      'The connector did not respond to a bounded MCP health check.'
  THEN
    RAISE EXCEPTION 'Degraded health transition was not sanitized or revision guarded';
  END IF;

  BEGIN
    PERFORM public.connector_health_record(
      owner_workspace_id, test_actor_id, test_installation_id, 2, true,
      clock_timestamp()
    );
    RAISE EXCEPTION 'A stale health update was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
  BEGIN
    PERFORM public.connector_health_record(
      other_workspace_id, test_actor_id, test_installation_id, 3, true,
      clock_timestamp()
    );
    RAISE EXCEPTION 'A cross-tenant health update was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;

  SELECT * INTO installation_record FROM public.connector_health_record(
    owner_workspace_id, test_actor_id, test_installation_id, 3, true,
    clock_timestamp()
  );
  IF installation_record.status <> 'active'
    OR installation_record.revision <> 4
    OR installation_record.failure_code IS NOT NULL
    OR installation_record.failure_summary IS NOT NULL
  THEN
    RAISE EXCEPTION 'Healthy recovery did not clear the sanitized failure state';
  END IF;

  SELECT * INTO installation_record FROM public.connector_disconnect(
    owner_workspace_id, test_actor_id, test_installation_id,
    ARRAY[
      '01900000-0000-7000-8000-00000000b011'::uuid,
      '01900000-0000-7000-8000-00000000b012'::uuid,
      '01900000-0000-7000-8000-00000000b013'::uuid,
      '01900000-0000-7000-8000-00000000b014'::uuid
    ]
  );
  IF installation_record.status <> 'revoked'
    OR installation_record.credential_id IS NOT NULL
    OR installation_record.revoked_at IS NULL
    OR EXISTS (
      SELECT 1 FROM public.connector_tools AS tool
      WHERE tool.workspace_id = owner_workspace_id
        AND tool.installation_id = test_installation_id
    )
  THEN
    RAISE EXCEPTION 'Disconnect did not revoke the installation and remove its tools';
  END IF;

  -- An exact retry is idempotent and cannot recreate access.
  PERFORM public.connector_disconnect(
    owner_workspace_id, test_actor_id, test_installation_id,
    ARRAY[
      '01900000-0000-7000-8000-00000000b011'::uuid,
      '01900000-0000-7000-8000-00000000b012'::uuid,
      '01900000-0000-7000-8000-00000000b013'::uuid,
      '01900000-0000-7000-8000-00000000b014'::uuid
    ]
  );

  BEGIN
    PERFORM public.connector_disconnect(
      other_workspace_id, test_actor_id, test_installation_id,
      ARRAY[
        '01900000-0000-7000-8000-00000000b021'::uuid,
        '01900000-0000-7000-8000-00000000b022'::uuid,
        '01900000-0000-7000-8000-00000000b023'::uuid,
        '01900000-0000-7000-8000-00000000b024'::uuid
      ]
    );
    RAISE EXCEPTION 'A cross-tenant disconnect was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
END
$w10_connector_lifecycle_acceptance$;

ROLLBACK;
