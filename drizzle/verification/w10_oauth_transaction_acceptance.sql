BEGIN;

DO $w10_oauth_transaction_acceptance$
DECLARE
  target_auth_user_id uuid;
  test_actor_id uuid;
  test_session_id uuid;
  test_workspace_id uuid := '01900000-0000-7000-8000-000000007101';
  other_workspace_id uuid := '01900000-0000-7000-8000-000000007102';
  test_installation_id uuid := '01900000-0000-7000-8000-000000007103';
  first_transaction_id uuid := '01900000-0000-7000-8000-000000007104';
  second_transaction_id uuid := '01900000-0000-7000-8000-000000007105';
  old_state_hash text := repeat('a', 64);
  current_state_hash text := repeat('b', 64);
  consumed_record record;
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
    RAISE EXCEPTION 'No active auth session/actor available for OAuth acceptance';
  END IF;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
  VALUES
    (test_workspace_id, test_actor_id, 'organization', 'W10 OAuth Acceptance'),
    (other_workspace_id, test_actor_id, 'organization', 'W10 OAuth Other Tenant');
  INSERT INTO public.memberships (workspace_id, actor_id, role, status)
  VALUES
    (test_workspace_id, test_actor_id, 'owner', 'active'),
    (other_workspace_id, test_actor_id, 'owner', 'active');
  INSERT INTO public.connector_catalog (
    id, display_name, description, category, auth_type, default_endpoint_url,
    allowed_capabilities, default_scopes
  ) VALUES (
    'w10-oauth-fixture', 'W10 OAuth Fixture', 'Rollback-only OAuth fixture',
    'testing', 'oauth', 'https://connector.example/mcp', '[]'::jsonb, '[]'::jsonb
  );
  INSERT INTO public.connector_installations (
    id, workspace_id, created_by_actor_id, catalog_id, status, auth_type,
    endpoint_url, catalog_config_version, selected_capabilities, configuration,
    idempotency_key, request_hash
  ) VALUES (
    test_installation_id, test_workspace_id, test_actor_id, 'w10-oauth-fixture',
    'pending', 'oauth', 'https://connector.example/mcp', 1, '[]'::jsonb,
    '{}'::jsonb, '01900000-0000-7000-8000-000000007106', repeat('c', 64)
  );

  PERFORM public.connector_oauth_transaction_create(
    test_workspace_id, test_actor_id, test_installation_id, test_session_id,
    first_transaction_id, old_state_hash,
    'https://paradox.example/auth/connectors/callback',
    clock_timestamp() + interval '10 minutes',
    'https://auth.example/', 'https://auth.example/authorize',
    'https://auth.example/token', 'https://connector.example/mcp',
    'w10-client', 'none', ARRAY['tools:read']::text[], NULL,
    1, 'A256GCM', 'v1',
    'Y2lwaGVydGV4dA', 'bm9uY2U', 'dGFn', 'd3JhcHBlZGtleQ',
    'd3JhcG5vbmNl', 'd3JhcHRhZw'
  );
  PERFORM public.connector_oauth_transaction_create(
    test_workspace_id, test_actor_id, test_installation_id, test_session_id,
    second_transaction_id, current_state_hash,
    'https://paradox.example/auth/connectors/callback',
    clock_timestamp() + interval '10 minutes',
    'https://auth.example/', 'https://auth.example/authorize',
    'https://auth.example/token', 'https://connector.example/mcp',
    'w10-client', 'client_secret_basic', ARRAY['tools:read']::text[],
    'https://auth.example/register/w10-client', 1, 'A256GCM', 'v1',
    'Y2lwaGVydGV4dA', 'bm9uY2U', 'dGFn', 'd3JhcHBlZGtleQ',
    'd3JhcG5vbmNl', 'd3JhcHRhZw'
  );

  IF NOT EXISTS (
    SELECT 1 FROM private.connector_oauth_transactions
    WHERE id = first_transaction_id AND consumed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Replacement transaction did not invalidate prior state';
  END IF;

  BEGIN
    PERFORM public.connector_oauth_transaction_consume(
      test_workspace_id, test_actor_id,
      '00000000-0000-4000-8000-000000000001'::uuid, current_state_hash
    );
    RAISE EXCEPTION 'Callback session substitution was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
  BEGIN
    PERFORM public.connector_oauth_transaction_consume(
      other_workspace_id, test_actor_id, test_session_id, current_state_hash
    );
    RAISE EXCEPTION 'Cross-tenant callback substitution was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;

  SELECT * INTO consumed_record
  FROM public.connector_oauth_transaction_consume(
    test_workspace_id, test_actor_id, test_session_id, current_state_hash
  );
  IF consumed_record.id <> second_transaction_id
    OR consumed_record.installation_id <> test_installation_id
    OR consumed_record.client_id <> 'w10-client'
    OR consumed_record.token_endpoint <> 'https://auth.example/token'
    OR consumed_record.resource <> 'https://connector.example/mcp'
    OR consumed_record.token_endpoint_auth_method <> 'client_secret_basic'
    OR consumed_record.scopes <> ARRAY['tools:read']::text[] THEN
    RAISE EXCEPTION 'OAuth transaction returned the wrong tenant-bound record';
  END IF;

  BEGIN
    PERFORM public.connector_oauth_transaction_consume(
      test_workspace_id, test_actor_id, test_session_id, current_state_hash
    );
    RAISE EXCEPTION 'OAuth state replay was accepted';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;

  IF NOT EXISTS (
    SELECT 1 FROM public.connector_installations
    WHERE workspace_id = test_workspace_id AND id = test_installation_id
      AND status = 'authorizing'
  ) THEN
    RAISE EXCEPTION 'Connector installation did not enter authorizing state';
  END IF;
END
$w10_oauth_transaction_acceptance$;

ROLLBACK;
