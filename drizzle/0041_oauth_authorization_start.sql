DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM private.connector_oauth_transactions) THEN
    RAISE EXCEPTION 'OAuth authorization-start migration requires an empty transaction table';
  END IF;
END;
$$;
--> statement-breakpoint
DROP FUNCTION public.connector_oauth_transaction_create(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, integer, text,
  text, text, text, text, text, text, text
);
DROP FUNCTION public.connector_oauth_transaction_consume(uuid, uuid, uuid, text);
--> statement-breakpoint
ALTER TABLE private.connector_oauth_transactions
  ADD COLUMN authorization_server text NOT NULL,
  ADD COLUMN authorization_endpoint text NOT NULL,
  ADD COLUMN token_endpoint text NOT NULL,
  ADD COLUMN resource text NOT NULL,
  ADD COLUMN client_id text NOT NULL,
  ADD COLUMN token_endpoint_auth_method text NOT NULL,
  ADD COLUMN scopes text[] DEFAULT ARRAY[]::text[] NOT NULL,
  ADD COLUMN registration_client_uri text;
ALTER TABLE private.connector_oauth_transactions
  DROP CONSTRAINT connector_oauth_transactions_envelope_check,
  ADD CONSTRAINT connector_oauth_transactions_envelope_check CHECK (
    envelope_version = 1 AND algorithm = 'A256GCM'
    AND char_length(key_version) BETWEEN 1 AND 32
    AND octet_length(ciphertext) BETWEEN 1 AND 65536
    AND octet_length(data_nonce) BETWEEN 1 AND 64
    AND octet_length(data_tag) BETWEEN 1 AND 64
    AND octet_length(wrapped_key) BETWEEN 1 AND 128
    AND octet_length(wrapping_nonce) BETWEEN 1 AND 64
    AND octet_length(wrapping_tag) BETWEEN 1 AND 64
  ),
  ADD CONSTRAINT connector_oauth_transactions_provider_metadata_check CHECK (
    char_length(authorization_server) BETWEEN 1 AND 2048
    AND char_length(authorization_endpoint) BETWEEN 1 AND 2048
    AND char_length(token_endpoint) BETWEEN 1 AND 2048
    AND char_length(resource) BETWEEN 1 AND 2048
    AND char_length(client_id) BETWEEN 1 AND 1024
    AND token_endpoint_auth_method IN ('none', 'client_secret_basic', 'client_secret_post')
    AND cardinality(scopes) <= 64
    AND octet_length(array_to_string(scopes, ' ')) <= 10303
    AND (registration_client_uri IS NULL OR char_length(registration_client_uri) BETWEEN 1 AND 2048)
  );
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_transaction_create(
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
  id uuid,
  workspace_id uuid,
  actor_id uuid,
  installation_id uuid,
  session_id uuid,
  redirect_uri text,
  expires_at timestamptz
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
  SELECT membership.role
  INTO actor_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';

  IF NOT FOUND OR actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth authorization is not permitted.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM auth.sessions AS session
    JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
    WHERE session.id = target_session_id
      AND actor.id = target_actor_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OAuth authorization is not permitted.';
  END IF;

  SELECT installation.auth_type, installation.status
  INTO installation_auth_type, installation_status
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
  FOR UPDATE;

  IF NOT FOUND OR installation_auth_type <> 'oauth'
    OR installation_status IN ('disabled', 'revoking', 'revoked') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  UPDATE private.connector_oauth_transactions AS transaction
  SET consumed_at = pg_catalog.clock_timestamp()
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
  SET status = 'authorizing', revision = revision + 1,
    updated_at = pg_catalog.clock_timestamp()
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  RETURN QUERY
  SELECT transaction.id, transaction.workspace_id, transaction.actor_id,
    transaction.installation_id, transaction.session_id,
    transaction.redirect_uri, transaction.expires_at
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.id = proposed_transaction_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_oauth_transaction_consume(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_state_hash text
)
RETURNS TABLE (
  id uuid,
  installation_id uuid,
  redirect_uri text,
  authorization_server text,
  authorization_endpoint text,
  token_endpoint text,
  resource text,
  client_id text,
  token_endpoint_auth_method text,
  scopes text[],
  registration_client_uri text,
  envelope_version integer,
  algorithm text,
  key_version text,
  ciphertext text,
  data_nonce text,
  data_tag text,
  wrapped_key text,
  wrapping_nonce text,
  wrapping_tag text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  consumed_id uuid;
BEGIN
  UPDATE private.connector_oauth_transactions AS transaction
  SET consumed_at = pg_catalog.clock_timestamp()
  WHERE transaction.workspace_id = target_workspace_id
    AND transaction.actor_id = target_actor_id
    AND transaction.session_id = target_session_id
    AND transaction.state_hash = target_state_hash
    AND transaction.consumed_at IS NULL
    AND transaction.expires_at > pg_catalog.clock_timestamp()
    AND EXISTS (
      SELECT 1
      FROM auth.sessions AS session
      JOIN public.actors AS actor ON actor.auth_user_id = session.user_id
      WHERE session.id = target_session_id
        AND actor.id = target_actor_id
    )
  RETURNING transaction.id INTO consumed_id;

  IF consumed_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'OAuth authorization transaction is unavailable.';
  END IF;

  RETURN QUERY
  SELECT transaction.id, transaction.installation_id, transaction.redirect_uri,
    transaction.authorization_server, transaction.authorization_endpoint,
    transaction.token_endpoint, transaction.resource, transaction.client_id,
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
REVOKE ALL ON FUNCTION public.connector_oauth_transaction_create(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, text, text, text,
  text, text, text, text[], text, integer, text, text, text, text, text,
  text, text, text
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_transaction_consume(
  uuid, uuid, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_oauth_transaction_create(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, text, text, text,
  text, text, text, text[], text, integer, text, text, text, text, text,
  text, text, text
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_transaction_consume(
  uuid, uuid, uuid, text
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
