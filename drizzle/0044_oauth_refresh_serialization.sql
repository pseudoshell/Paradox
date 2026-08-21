ALTER TABLE private.connector_oauth_bindings
  ADD COLUMN revision integer DEFAULT 1 NOT NULL,
  ADD COLUMN refresh_lease_token uuid,
  ADD COLUMN refresh_lease_expires_at timestamptz,
  ADD COLUMN last_refresh_at timestamptz,
  ADD COLUMN refresh_failure_count integer DEFAULT 0 NOT NULL,
  ADD COLUMN refresh_failure_code text,
  ADD CONSTRAINT connector_oauth_bindings_revision_check CHECK (revision > 0),
  ADD CONSTRAINT connector_oauth_bindings_refresh_lease_check CHECK (
    (refresh_lease_token IS NULL) = (refresh_lease_expires_at IS NULL)
    AND (refresh_lease_token IS NULL OR substring(refresh_lease_token::text from 15 for 1) = '7')
  ),
  ADD CONSTRAINT connector_oauth_bindings_refresh_failure_check CHECK (
    refresh_failure_count >= 0
    AND (refresh_failure_code IS NULL OR char_length(refresh_failure_code) BETWEEN 1 AND 80)
  );
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_refresh_claim(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_installation_id uuid,
  proposed_lease_token uuid,
  target_force boolean DEFAULT false
)
RETURNS TABLE (
  disposition text,
  installation_id uuid,
  binding_revision integer,
  lease_token uuid,
  access_credential_id uuid,
  refresh_credential_id uuid,
  client_credential_id uuid,
  token_endpoint text,
  client_id text,
  token_endpoint_auth_method text,
  resource text,
  granted_scopes text[],
  access_token_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  binding private.connector_oauth_bindings%ROWTYPE;
  installation_status text;
  now_at timestamptz := pg_catalog.clock_timestamp();
  result_disposition text;
  result_lease_token uuid;
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.memberships AS membership
      WHERE membership.workspace_id = target_workspace_id
        AND membership.actor_id = target_actor_id
        AND membership.status = 'active'
    )
    OR substring(proposed_lease_token::text from 15 for 1) <> '7' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth refresh is not permitted.';
  END IF;

  SELECT oauth_binding.* INTO binding
  FROM private.connector_oauth_bindings AS oauth_binding
  WHERE oauth_binding.workspace_id = target_workspace_id
    AND oauth_binding.installation_id = target_installation_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh is unavailable.';
  END IF;

  SELECT installation.status INTO installation_status
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND installation.auth_type = 'oauth'
  FOR UPDATE;
  IF NOT FOUND OR installation_status IN ('disabled', 'revoking', 'revoked', 'failed') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh is unavailable.';
  END IF;

  IF installation_status = 'reauth_required' THEN
    result_disposition := 'reauth_required';
  ELSIF NOT target_force AND (
    binding.access_token_expires_at IS NULL
    OR binding.access_token_expires_at > now_at + interval '60 seconds'
  ) THEN
    result_disposition := 'ready';
  ELSIF binding.refresh_credential_id IS NULL THEN
    UPDATE public.connector_installations AS installation
    SET status = 'reauth_required', failure_code = 'OAUTH_REFRESH_UNAVAILABLE',
      failure_summary = 'Connector authorization must be renewed.',
      revision = revision + 1, updated_at = now_at
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = target_installation_id;
    result_disposition := 'reauth_required';
  ELSIF binding.refresh_lease_expires_at IS NOT NULL
    AND binding.refresh_lease_expires_at > now_at THEN
    result_disposition := 'busy';
  ELSE
    UPDATE private.connector_oauth_bindings AS oauth_binding
    SET refresh_lease_token = proposed_lease_token,
      refresh_lease_expires_at = now_at + interval '30 seconds',
      revision = revision + 1,
      updated_at = now_at
    WHERE oauth_binding.workspace_id = target_workspace_id
      AND oauth_binding.installation_id = target_installation_id
    RETURNING oauth_binding.* INTO binding;
    result_disposition := 'claimed';
    result_lease_token := proposed_lease_token;
  END IF;

  RETURN QUERY SELECT result_disposition, binding.installation_id,
    binding.revision, result_lease_token, binding.access_credential_id,
    binding.refresh_credential_id, binding.client_credential_id,
    binding.token_endpoint, binding.client_id,
    binding.token_endpoint_auth_method, binding.resource,
    binding.granted_scopes, binding.access_token_expires_at;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_refresh_complete(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_installation_id uuid,
  target_lease_token uuid,
  target_binding_revision integer,
  proposed_access_credential_id uuid,
  proposed_access_create_audit_id uuid,
  proposed_access_revoke_audit_id uuid,
  target_access_envelope jsonb,
  proposed_refresh_credential_id uuid DEFAULT NULL,
  proposed_refresh_create_audit_id uuid DEFAULT NULL,
  proposed_refresh_revoke_audit_id uuid DEFAULT NULL,
  target_refresh_envelope jsonb DEFAULT NULL,
  target_granted_scopes text[] DEFAULT ARRAY[]::text[],
  target_access_token_expires_at timestamptz DEFAULT NULL
)
RETURNS TABLE (installation_id uuid, binding_revision integer, refreshed_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  binding private.connector_oauth_bindings%ROWTYPE;
  completed_at_value timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.memberships AS membership
      WHERE membership.workspace_id = target_workspace_id
        AND membership.actor_id = target_actor_id
        AND membership.status = 'active'
    ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth refresh is not permitted.';
  END IF;

  SELECT oauth_binding.* INTO binding
  FROM private.connector_oauth_bindings AS oauth_binding
  WHERE oauth_binding.workspace_id = target_workspace_id
    AND oauth_binding.installation_id = target_installation_id
    AND oauth_binding.refresh_lease_token = target_lease_token
    AND oauth_binding.refresh_lease_expires_at > completed_at_value
    AND oauth_binding.revision = target_binding_revision
  FOR UPDATE;
  IF NOT FOUND OR binding.refresh_credential_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh completion is unavailable.';
  END IF;

  IF jsonb_typeof(target_access_envelope) <> 'object'
    OR cardinality(target_granted_scopes) > 64
    OR (proposed_refresh_credential_id IS NULL) <> (proposed_refresh_create_audit_id IS NULL)
    OR (proposed_refresh_credential_id IS NULL) <> (proposed_refresh_revoke_audit_id IS NULL)
    OR (proposed_refresh_credential_id IS NULL) <> (target_refresh_envelope IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'OAuth refresh completion input is invalid.';
  END IF;

  PERFORM 1 FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND installation.auth_type = 'oauth'
    AND installation.status IN ('active', 'degraded')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh completion is unavailable.';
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
  VALUES (proposed_access_create_audit_id, target_workspace_id,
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
    VALUES (proposed_refresh_create_audit_id, target_workspace_id,
      proposed_refresh_credential_id, target_actor_id, 'oauth-refresh-token',
      'created', 'succeeded');
  END IF;

  UPDATE private.connector_oauth_bindings AS oauth_binding
  SET access_credential_id = proposed_access_credential_id,
    refresh_credential_id = COALESCE(proposed_refresh_credential_id, binding.refresh_credential_id),
    granted_scopes = target_granted_scopes,
    access_token_expires_at = target_access_token_expires_at,
    refresh_lease_token = NULL, refresh_lease_expires_at = NULL,
    last_refresh_at = completed_at_value, refresh_failure_count = 0,
    refresh_failure_code = NULL, revision = revision + 1, updated_at = completed_at_value
  WHERE oauth_binding.workspace_id = target_workspace_id
    AND oauth_binding.installation_id = target_installation_id;

  UPDATE public.connector_installations AS installation
  SET credential_id = proposed_access_credential_id, status = 'active',
    failure_code = NULL, failure_summary = NULL,
    revision = revision + 1, updated_at = completed_at_value
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  UPDATE private.credentials AS credential
  SET status = 'revoked', revoked_at = completed_at_value, updated_at = completed_at_value
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = binding.access_credential_id
    AND credential.purpose = 'oauth-access-token' AND credential.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh completion is unavailable.';
  END IF;
  INSERT INTO private.credential_audit_events
    (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
  VALUES (proposed_access_revoke_audit_id, target_workspace_id,
    binding.access_credential_id, target_actor_id, 'oauth-access-token',
    'revoked', 'succeeded');

  IF proposed_refresh_credential_id IS NOT NULL THEN
    UPDATE private.credentials AS credential
    SET status = 'revoked', revoked_at = completed_at_value, updated_at = completed_at_value
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = binding.refresh_credential_id
      AND credential.purpose = 'oauth-refresh-token' AND credential.status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh completion is unavailable.';
    END IF;
    INSERT INTO private.credential_audit_events
      (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
    VALUES (proposed_refresh_revoke_audit_id, target_workspace_id,
      binding.refresh_credential_id, target_actor_id, 'oauth-refresh-token',
      'revoked', 'succeeded');
  END IF;

  RETURN QUERY SELECT target_installation_id,
    target_binding_revision + 1, completed_at_value;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_refresh_fail(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_installation_id uuid,
  target_lease_token uuid,
  target_binding_revision integer,
  target_failure_code text,
  target_requires_reauthorization boolean,
  proposed_refresh_revoke_audit_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  binding private.connector_oauth_bindings%ROWTYPE;
  failed_at timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR target_failure_code !~ '^[A-Z0-9_]{1,80}$'
    OR target_requires_reauthorization <> (proposed_refresh_revoke_audit_id IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth refresh failure update is not permitted.';
  END IF;
  SELECT oauth_binding.* INTO binding
  FROM private.connector_oauth_bindings AS oauth_binding
  WHERE oauth_binding.workspace_id = target_workspace_id
    AND oauth_binding.installation_id = target_installation_id
    AND oauth_binding.refresh_lease_token = target_lease_token
    AND oauth_binding.refresh_lease_expires_at > failed_at
    AND oauth_binding.revision = target_binding_revision
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh failure update is unavailable.';
  END IF;

  UPDATE private.connector_oauth_bindings AS oauth_binding
  SET refresh_credential_id = CASE WHEN target_requires_reauthorization
      THEN NULL ELSE binding.refresh_credential_id END,
    refresh_lease_token = NULL, refresh_lease_expires_at = NULL,
    refresh_failure_count = refresh_failure_count + 1,
    refresh_failure_code = target_failure_code,
    revision = revision + 1, updated_at = failed_at
  WHERE oauth_binding.workspace_id = target_workspace_id
    AND oauth_binding.installation_id = target_installation_id;

  UPDATE public.connector_installations AS installation
  SET status = CASE WHEN target_requires_reauthorization
      THEN 'reauth_required' ELSE 'degraded' END,
    failure_code = target_failure_code,
    failure_summary = CASE WHEN target_requires_reauthorization
      THEN 'Connector authorization must be renewed.'
      ELSE 'Connector authorization refresh is temporarily unavailable.' END,
    revision = revision + 1, updated_at = failed_at
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  IF target_requires_reauthorization AND binding.refresh_credential_id IS NOT NULL THEN
    UPDATE private.credentials AS credential
    SET status = 'revoked', revoked_at = failed_at, updated_at = failed_at
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = binding.refresh_credential_id
      AND credential.purpose = 'oauth-refresh-token' AND credential.status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth refresh failure update is unavailable.';
    END IF;
    INSERT INTO private.credential_audit_events
      (id, workspace_id, credential_id, actor_id, purpose, action, outcome)
    VALUES (proposed_refresh_revoke_audit_id, target_workspace_id,
      binding.refresh_credential_id, target_actor_id, 'oauth-refresh-token',
      'revoked', 'succeeded');
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_oauth_refresh_claim(
  uuid, uuid, uuid, uuid, uuid, boolean
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_refresh_complete(
  uuid, uuid, uuid, uuid, uuid, integer, uuid, uuid, uuid, jsonb,
  uuid, uuid, uuid, jsonb, text[], timestamptz
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_refresh_fail(
  uuid, uuid, uuid, uuid, uuid, integer, text, boolean, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_oauth_refresh_claim(
  uuid, uuid, uuid, uuid, uuid, boolean
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_refresh_complete(
  uuid, uuid, uuid, uuid, uuid, integer, uuid, uuid, uuid, jsonb,
  uuid, uuid, uuid, jsonb, text[], timestamptz
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_refresh_fail(
  uuid, uuid, uuid, uuid, uuid, integer, text, boolean, uuid
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
