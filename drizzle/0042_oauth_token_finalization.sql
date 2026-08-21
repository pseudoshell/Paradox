ALTER TABLE private.credentials
  DROP CONSTRAINT credentials_purpose_check,
  ADD CONSTRAINT credentials_purpose_check CHECK (
    purpose IN ('connector-api-key', 'model-provider-key', 'oauth-access-token',
      'oauth-client-registration', 'oauth-refresh-token', 'search-provider-key',
      'webhook-secret')
  );

ALTER TABLE private.credential_audit_events
  DROP CONSTRAINT credential_audit_purpose_check,
  ADD CONSTRAINT credential_audit_purpose_check CHECK (
    purpose IN ('connector-api-key', 'model-provider-key', 'oauth-access-token',
      'oauth-client-registration', 'oauth-refresh-token', 'search-provider-key',
      'webhook-secret')
  );
--> statement-breakpoint
ALTER TABLE private.connector_oauth_transactions
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN failed_at timestamptz,
  ADD COLUMN failure_code text,
  ADD CONSTRAINT connector_oauth_transactions_completion_state_check CHECK (
    NOT (completed_at IS NOT NULL AND failed_at IS NOT NULL)
    AND (failure_code IS NULL) = (failed_at IS NULL)
    AND (failure_code IS NULL OR char_length(failure_code) BETWEEN 1 AND 80)
  );
--> statement-breakpoint
CREATE TABLE private.connector_oauth_bindings (
  workspace_id uuid NOT NULL,
  installation_id uuid NOT NULL,
  access_credential_id uuid NOT NULL,
  refresh_credential_id uuid,
  client_credential_id uuid,
  authorization_server text NOT NULL,
  token_endpoint text NOT NULL,
  client_id text NOT NULL,
  token_endpoint_auth_method text NOT NULL,
  resource text NOT NULL,
  granted_scopes text[] DEFAULT ARRAY[]::text[] NOT NULL,
  access_token_expires_at timestamptz,
  registration_client_uri text,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT connector_oauth_bindings_pkey PRIMARY KEY (workspace_id, installation_id),
  CONSTRAINT connector_oauth_bindings_installation_fk
    FOREIGN KEY (workspace_id, installation_id)
    REFERENCES public.connector_installations(workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT connector_oauth_bindings_access_credential_fk
    FOREIGN KEY (workspace_id, access_credential_id)
    REFERENCES private.credentials(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT connector_oauth_bindings_refresh_credential_fk
    FOREIGN KEY (workspace_id, refresh_credential_id)
    REFERENCES private.credentials(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT connector_oauth_bindings_client_credential_fk
    FOREIGN KEY (workspace_id, client_credential_id)
    REFERENCES private.credentials(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT connector_oauth_bindings_metadata_check CHECK (
    char_length(authorization_server) BETWEEN 1 AND 2048
    AND char_length(token_endpoint) BETWEEN 1 AND 2048
    AND char_length(client_id) BETWEEN 1 AND 1024
    AND token_endpoint_auth_method IN ('none', 'client_secret_basic', 'client_secret_post')
    AND char_length(resource) BETWEEN 1 AND 2048
    AND cardinality(granted_scopes) <= 64
    AND octet_length(array_to_string(granted_scopes, ' ')) <= 10303
    AND (registration_client_uri IS NULL OR char_length(registration_client_uri) BETWEEN 1 AND 2048)
  )
);

CREATE INDEX connector_oauth_bindings_refresh_credential_idx
  ON private.connector_oauth_bindings(workspace_id, refresh_credential_id)
  WHERE refresh_credential_id IS NOT NULL;
CREATE INDEX connector_oauth_bindings_client_credential_idx
  ON private.connector_oauth_bindings(workspace_id, client_credential_id)
  WHERE client_credential_id IS NOT NULL;

ALTER TABLE private.connector_oauth_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.connector_oauth_bindings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.connector_oauth_bindings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.connector_oauth_bindings TO service_role;
--> statement-breakpoint
CREATE FUNCTION private.connector_session_matches_actor(
  target_session_id uuid,
  target_actor_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.sessions AS session
    JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
    WHERE session.id = target_session_id
      AND actor.id = target_actor_id
  );
$$;

REVOKE ALL ON FUNCTION private.connector_session_matches_actor(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.connector_session_matches_actor(uuid, uuid)
  TO service_role;
GRANT UPDATE ON TABLE public.connector_installations TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.vault_list_credentials(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid, workspace_id uuid, created_by_actor_id uuid, purpose text,
  provider text, label text, status text, hint text, scopes jsonb,
  key_version text, last_used_at timestamptz, revoked_at timestamptz,
  created_at timestamptz, updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit IS NULL OR target_limit < 1 OR target_limit > 100 OR NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Credential operation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT credential.id, credential.workspace_id, credential.created_by_actor_id,
    credential.purpose, credential.provider, credential.label, credential.status,
    credential.hint, credential.scopes, credential.key_version,
    credential.last_used_at, credential.revoked_at, credential.created_at,
    credential.updated_at
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.purpose IN (
      'connector-api-key', 'model-provider-key', 'search-provider-key', 'webhook-secret'
    )
  ORDER BY credential.updated_at DESC, credential.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.connector_oauth_transaction_create(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_installation_id uuid,
  target_session_id uuid,
  proposed_transaction_id uuid,
  target_state_hash text,
  target_redirect_uri text,
  target_expires_at timestamptz,
  target_authorization_server text,
  target_authorization_endpoint text,
  target_token_endpoint text,
  target_resource text,
  target_client_id text,
  target_token_endpoint_auth_method text,
  target_scopes text[],
  target_registration_client_uri text,
  target_envelope_version integer,
  target_algorithm text,
  target_key_version text,
  target_ciphertext text,
  target_data_nonce text,
  target_data_tag text,
  target_wrapped_key text,
  target_wrapping_nonce text,
  target_wrapping_tag text
)
RETURNS TABLE (
  id uuid, workspace_id uuid, actor_id uuid, installation_id uuid,
  session_id uuid, redirect_uri text, expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  actor_role text;
  installation_auth_type text;
  installation_status text;
BEGIN
  SELECT membership.role INTO actor_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';

  IF NOT FOUND OR actor_role NOT IN ('owner', 'admin')
    OR NOT private.connector_session_matches_actor(target_session_id, target_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth authorization is not permitted.';
  END IF;

  SELECT installation.auth_type, installation.status
  INTO installation_auth_type, installation_status
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
  FOR UPDATE;

  IF NOT FOUND OR installation_auth_type <> 'oauth'
    OR installation_status NOT IN ('pending', 'authorizing', 'failed') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM private.connector_oauth_transactions AS transaction
    WHERE transaction.workspace_id = target_workspace_id
      AND transaction.installation_id = target_installation_id
      AND transaction.consumed_at > pg_catalog.clock_timestamp() - interval '2 minutes'
      AND transaction.completed_at IS NULL AND transaction.failed_at IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  UPDATE private.connector_oauth_transactions AS transaction
  SET consumed_at = pg_catalog.clock_timestamp(), failed_at = pg_catalog.clock_timestamp(),
    failure_code = 'OAUTH_TRANSACTION_REPLACED'
  WHERE transaction.workspace_id = target_workspace_id
    AND transaction.installation_id = target_installation_id
    AND transaction.consumed_at IS NULL;

  INSERT INTO private.connector_oauth_transactions (
    id, workspace_id, actor_id, installation_id, session_id, state_hash,
    redirect_uri, expires_at, authorization_server, authorization_endpoint,
    token_endpoint, resource, client_id, token_endpoint_auth_method, scopes,
    registration_client_uri, envelope_version, algorithm, key_version,
    ciphertext, data_nonce, data_tag, wrapped_key, wrapping_nonce, wrapping_tag
  ) VALUES (
    proposed_transaction_id, target_workspace_id, target_actor_id,
    target_installation_id, target_session_id, target_state_hash,
    target_redirect_uri, target_expires_at, target_authorization_server,
    target_authorization_endpoint, target_token_endpoint, target_resource,
    target_client_id, target_token_endpoint_auth_method, target_scopes,
    target_registration_client_uri, target_envelope_version, target_algorithm,
    target_key_version, target_ciphertext, target_data_nonce, target_data_tag,
    target_wrapped_key, target_wrapping_nonce, target_wrapping_tag
  );

  UPDATE public.connector_installations AS installation
  SET status = 'authorizing', failure_code = NULL, failure_summary = NULL,
    revision = revision + 1, updated_at = pg_catalog.clock_timestamp()
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  RETURN QUERY SELECT transaction.id, transaction.workspace_id,
    transaction.actor_id, transaction.installation_id, transaction.session_id,
    transaction.redirect_uri, transaction.expires_at
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.id = proposed_transaction_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.connector_oauth_transaction_consume(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_state_hash text
)
RETURNS TABLE (
  id uuid, installation_id uuid, redirect_uri text,
  authorization_server text, authorization_endpoint text, token_endpoint text,
  resource text, client_id text, token_endpoint_auth_method text, scopes text[],
  registration_client_uri text, envelope_version integer, algorithm text,
  key_version text, ciphertext text, data_nonce text, data_tag text,
  wrapped_key text, wrapping_nonce text, wrapping_tag text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE consumed_id uuid;
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  UPDATE private.connector_oauth_transactions AS transaction
  SET consumed_at = pg_catalog.clock_timestamp()
  WHERE transaction.workspace_id = target_workspace_id
    AND transaction.actor_id = target_actor_id
    AND transaction.session_id = target_session_id
    AND transaction.state_hash = target_state_hash
    AND transaction.consumed_at IS NULL
    AND transaction.expires_at > pg_catalog.clock_timestamp()
  RETURNING transaction.id INTO consumed_id;

  IF consumed_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  RETURN QUERY SELECT transaction.id, transaction.installation_id,
    transaction.redirect_uri, transaction.authorization_server,
    transaction.authorization_endpoint, transaction.token_endpoint,
    transaction.resource, transaction.client_id,
    transaction.token_endpoint_auth_method, transaction.scopes,
    transaction.registration_client_uri, transaction.envelope_version,
    transaction.algorithm, transaction.key_version, transaction.ciphertext,
    transaction.data_nonce, transaction.data_tag, transaction.wrapped_key,
    transaction.wrapping_nonce, transaction.wrapping_tag
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.id = consumed_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_complete(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_transaction_id uuid,
  proposed_access_credential_id uuid,
  proposed_access_audit_event_id uuid,
  target_access_envelope jsonb,
  proposed_refresh_credential_id uuid DEFAULT NULL,
  proposed_refresh_audit_event_id uuid DEFAULT NULL,
  target_refresh_envelope jsonb DEFAULT NULL,
  proposed_client_credential_id uuid DEFAULT NULL,
  proposed_client_audit_event_id uuid DEFAULT NULL,
  target_client_envelope jsonb DEFAULT NULL,
  target_granted_scopes text[] DEFAULT ARRAY[]::text[],
  target_access_token_expires_at timestamptz DEFAULT NULL
)
RETURNS TABLE (installation_id uuid, status text, completed_at timestamptz, replayed boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_transaction private.connector_oauth_transactions%ROWTYPE;
  completion_time timestamptz;
  existing_access_id uuid;
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth completion is not permitted.';
  END IF;

  SELECT transaction.* INTO target_transaction
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.id = target_transaction_id
    AND transaction.workspace_id = target_workspace_id
    AND transaction.actor_id = target_actor_id
    AND transaction.session_id = target_session_id
  FOR UPDATE;

  IF NOT FOUND OR target_transaction.consumed_at IS NULL
    OR target_transaction.failed_at IS NOT NULL
    OR target_transaction.consumed_at < pg_catalog.clock_timestamp() - interval '2 minutes' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  END IF;

  IF target_transaction.completed_at IS NOT NULL THEN
    SELECT binding.access_credential_id INTO existing_access_id
    FROM private.connector_oauth_bindings AS binding
    WHERE binding.workspace_id = target_workspace_id
      AND binding.installation_id = target_transaction.installation_id;
    IF existing_access_id = proposed_access_credential_id THEN
      RETURN QUERY SELECT target_transaction.installation_id, 'active'::text,
        target_transaction.completed_at, true;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  END IF;

  IF jsonb_typeof(target_access_envelope) <> 'object'
    OR (proposed_refresh_credential_id IS NULL) <> (proposed_refresh_audit_event_id IS NULL)
    OR (proposed_refresh_credential_id IS NULL) <> (target_refresh_envelope IS NULL)
    OR (proposed_client_credential_id IS NULL) <> (proposed_client_audit_event_id IS NULL)
    OR (proposed_client_credential_id IS NULL) <> (target_client_envelope IS NULL)
    OR (target_transaction.token_endpoint_auth_method <> 'none' AND proposed_client_credential_id IS NULL)
    OR cardinality(target_granted_scopes) > 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'OAuth completion input is invalid.';
  END IF;

  PERFORM 1 FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_transaction.installation_id
    AND installation.auth_type = 'oauth' AND installation.status = 'authorizing'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  END IF;

  INSERT INTO private.credentials (
    id, workspace_id, created_by_actor_id, purpose, provider, label, hint, scopes,
    envelope_version, algorithm, key_version, ciphertext, data_nonce, data_tag,
    wrapped_key, wrapping_nonce, wrapping_tag
  ) VALUES (
    proposed_access_credential_id, target_workspace_id, target_actor_id,
    'oauth-access-token', 'connector-oauth', 'Connector OAuth access token', NULL,
    to_jsonb(target_granted_scopes), (target_access_envelope->>'envelope_version')::integer,
    target_access_envelope->>'algorithm', target_access_envelope->>'key_version',
    target_access_envelope->>'ciphertext', target_access_envelope->>'data_nonce',
    target_access_envelope->>'data_tag', target_access_envelope->>'wrapped_key',
    target_access_envelope->>'wrapping_nonce', target_access_envelope->>'wrapping_tag'
  );

  INSERT INTO private.credential_audit_events
    (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
  VALUES (proposed_access_audit_event_id, target_workspace_id,
    proposed_access_credential_id, target_actor_id, 'oauth-access-token',
    'created', 'succeeded');

  IF proposed_refresh_credential_id IS NOT NULL THEN
    INSERT INTO private.credentials (
      id, workspace_id, created_by_actor_id, purpose, provider, label, hint, scopes,
      envelope_version, algorithm, key_version, ciphertext, data_nonce, data_tag,
      wrapped_key, wrapping_nonce, wrapping_tag
    ) VALUES (
      proposed_refresh_credential_id, target_workspace_id, target_actor_id,
      'oauth-refresh-token', 'connector-oauth', 'Connector OAuth refresh token', NULL,
      to_jsonb(target_granted_scopes), (target_refresh_envelope->>'envelope_version')::integer,
      target_refresh_envelope->>'algorithm', target_refresh_envelope->>'key_version',
      target_refresh_envelope->>'ciphertext', target_refresh_envelope->>'data_nonce',
      target_refresh_envelope->>'data_tag', target_refresh_envelope->>'wrapped_key',
      target_refresh_envelope->>'wrapping_nonce', target_refresh_envelope->>'wrapping_tag'
    );
    INSERT INTO private.credential_audit_events
      (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
    VALUES (proposed_refresh_audit_event_id, target_workspace_id,
      proposed_refresh_credential_id, target_actor_id, 'oauth-refresh-token',
      'created', 'succeeded');
  END IF;

  IF proposed_client_credential_id IS NOT NULL THEN
    INSERT INTO private.credentials (
      id, workspace_id, created_by_actor_id, purpose, provider, label, hint, scopes,
      envelope_version, algorithm, key_version, ciphertext, data_nonce, data_tag,
      wrapped_key, wrapping_nonce, wrapping_tag
    ) VALUES (
      proposed_client_credential_id, target_workspace_id, target_actor_id,
      'oauth-client-registration', 'connector-oauth', 'Connector OAuth client registration',
      NULL, '[]'::jsonb, (target_client_envelope->>'envelope_version')::integer,
      target_client_envelope->>'algorithm', target_client_envelope->>'key_version',
      target_client_envelope->>'ciphertext', target_client_envelope->>'data_nonce',
      target_client_envelope->>'data_tag', target_client_envelope->>'wrapped_key',
      target_client_envelope->>'wrapping_nonce', target_client_envelope->>'wrapping_tag'
    );
    INSERT INTO private.credential_audit_events
      (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
    VALUES (proposed_client_audit_event_id, target_workspace_id,
      proposed_client_credential_id, target_actor_id, 'oauth-client-registration',
      'created', 'succeeded');
  END IF;

  INSERT INTO private.connector_oauth_bindings (
    workspace_id, installation_id, access_credential_id, refresh_credential_id,
    client_credential_id, authorization_server, token_endpoint, client_id,
    token_endpoint_auth_method, resource, granted_scopes,
    access_token_expires_at, registration_client_uri
  ) VALUES (
    target_workspace_id, target_transaction.installation_id,
    proposed_access_credential_id, proposed_refresh_credential_id,
    proposed_client_credential_id, target_transaction.authorization_server,
    target_transaction.token_endpoint, target_transaction.client_id,
    target_transaction.token_endpoint_auth_method, target_transaction.resource,
    target_granted_scopes, target_access_token_expires_at,
    target_transaction.registration_client_uri
  );

  completion_time := pg_catalog.clock_timestamp();
  UPDATE public.connector_installations AS installation
  SET credential_id = proposed_access_credential_id, status = 'active',
    failure_code = NULL, failure_summary = NULL, revision = revision + 1,
    updated_at = completion_time
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_transaction.installation_id;
  UPDATE private.connector_oauth_transactions AS transaction
  SET completed_at = completion_time
  WHERE transaction.id = target_transaction_id;

  RETURN QUERY SELECT target_transaction.installation_id, 'active'::text,
    completion_time, false;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_fail(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_transaction_id uuid,
  target_failure_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE target_installation_id uuid;
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR target_failure_code !~ '^[A-Z0-9_]{1,80}$' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth failure update is not permitted.';
  END IF;

  UPDATE private.connector_oauth_transactions AS transaction
  SET failed_at = pg_catalog.clock_timestamp(), failure_code = target_failure_code
  WHERE transaction.id = target_transaction_id
    AND transaction.workspace_id = target_workspace_id
    AND transaction.actor_id = target_actor_id
    AND transaction.session_id = target_session_id
    AND transaction.consumed_at IS NOT NULL
    AND transaction.consumed_at > pg_catalog.clock_timestamp() - interval '2 minutes'
    AND transaction.completed_at IS NULL AND transaction.failed_at IS NULL
  RETURNING transaction.installation_id INTO target_installation_id;
  IF target_installation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth failure update is unavailable.';
  END IF;

  UPDATE public.connector_installations AS installation
  SET status = 'failed', failure_code = target_failure_code,
    failure_summary = 'OAuth authorization could not be completed.',
    revision = revision + 1, updated_at = pg_catalog.clock_timestamp()
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_completion_result(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_state_hash text
)
RETURNS TABLE (installation_id uuid, status text, completed_at timestamptz, replayed boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE target_transaction private.connector_oauth_transactions%ROWTYPE;
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  END IF;
  SELECT transaction.* INTO target_transaction
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.workspace_id = target_workspace_id
    AND transaction.actor_id = target_actor_id
    AND transaction.session_id = target_session_id
    AND transaction.state_hash = target_state_hash;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  ELSIF target_transaction.failed_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0006', MESSAGE = 'OAuth authorization failed.';
  ELSIF target_transaction.completed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth completion is unavailable.';
  END IF;
  RETURN QUERY SELECT target_transaction.installation_id, 'active'::text,
    target_transaction.completed_at, true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_oauth_complete(
  uuid, uuid, uuid, uuid, uuid, uuid, jsonb, uuid, uuid, jsonb, uuid, uuid,
  jsonb, text[], timestamptz
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_fail(uuid, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_completion_result(uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_oauth_complete(
  uuid, uuid, uuid, uuid, uuid, uuid, jsonb, uuid, uuid, jsonb, uuid, uuid,
  jsonb, text[], timestamptz
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_fail(uuid, uuid, uuid, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_completion_result(uuid, uuid, uuid, text)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
