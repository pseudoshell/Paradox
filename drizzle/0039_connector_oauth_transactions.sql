CREATE TABLE "private"."connector_oauth_transactions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "installation_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "state_hash" text NOT NULL,
  "redirect_uri" text NOT NULL,
  "envelope_version" integer NOT NULL,
  "algorithm" text NOT NULL,
  "key_version" text NOT NULL,
  "ciphertext" text NOT NULL,
  "data_nonce" text NOT NULL,
  "data_tag" text NOT NULL,
  "wrapped_key" text NOT NULL,
  "wrapping_nonce" text NOT NULL,
  "wrapping_tag" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "connector_oauth_transactions_state_hash_unique" UNIQUE("state_hash"),
  CONSTRAINT "connector_oauth_transactions_workspace_actor_fk"
    FOREIGN KEY ("workspace_id", "actor_id")
    REFERENCES "public"."memberships"("workspace_id", "actor_id")
    ON DELETE CASCADE,
  CONSTRAINT "connector_oauth_transactions_workspace_installation_fk"
    FOREIGN KEY ("workspace_id", "installation_id")
    REFERENCES "public"."connector_installations"("workspace_id", "id")
    ON DELETE CASCADE,
  CONSTRAINT "connector_oauth_transactions_session_fk"
    FOREIGN KEY ("session_id") REFERENCES "auth"."sessions"("id")
    ON DELETE CASCADE,
  CONSTRAINT "connector_oauth_transactions_id_uuid_v7_check"
    CHECK (substring("id"::text from 15 for 1) = '7'),
  CONSTRAINT "connector_oauth_transactions_state_hash_check"
    CHECK ("state_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "connector_oauth_transactions_redirect_check"
    CHECK (
      char_length("redirect_uri") BETWEEN 1 AND 2048
      AND (
        "redirect_uri" ~ '^https://[^/?#[:space:]]+(?::[0-9]{1,5})?/auth/connectors/callback$'
        OR "redirect_uri" ~ '^http://(localhost|127\\.0\\.0\\.1|\\[::1\\])(?::[0-9]{1,5})?/auth/connectors/callback$'
      )
    ),
  CONSTRAINT "connector_oauth_transactions_envelope_check"
    CHECK (
      "envelope_version" = 1 AND "algorithm" = 'A256GCM'
      AND char_length("key_version") BETWEEN 1 AND 32
      AND octet_length("ciphertext") BETWEEN 1 AND 1024
      AND octet_length("data_nonce") BETWEEN 1 AND 64
      AND octet_length("data_tag") BETWEEN 1 AND 64
      AND octet_length("wrapped_key") BETWEEN 1 AND 128
      AND octet_length("wrapping_nonce") BETWEEN 1 AND 64
      AND octet_length("wrapping_tag") BETWEEN 1 AND 64
    ),
  CONSTRAINT "connector_oauth_transactions_expiry_check"
    CHECK (
      "expires_at" > "created_at"
      AND "expires_at" <= "created_at" + interval '15 minutes'
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX "connector_oauth_transactions_open_installation_unique"
  ON "private"."connector_oauth_transactions" ("workspace_id", "installation_id")
  WHERE "consumed_at" IS NULL;
CREATE INDEX "connector_oauth_transactions_open_expiry_idx"
  ON "private"."connector_oauth_transactions" ("expires_at")
  WHERE "consumed_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "private"."connector_oauth_transactions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.connector_oauth_transactions
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE private.connector_oauth_transactions TO service_role;
--> statement-breakpoint
CREATE FUNCTION "public"."connector_oauth_transaction_create"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_installation_id" uuid,
  "target_session_id" uuid,
  "proposed_transaction_id" uuid,
  "target_state_hash" text,
  "target_redirect_uri" text,
  "target_expires_at" timestamptz,
  "target_envelope_version" integer,
  "target_algorithm" text,
  "target_key_version" text,
  "target_ciphertext" text,
  "target_data_nonce" text,
  "target_data_tag" text,
  "target_wrapped_key" text,
  "target_wrapping_nonce" text,
  "target_wrapping_tag" text
)
RETURNS TABLE (
  "id" uuid,
  "workspace_id" uuid,
  "actor_id" uuid,
  "installation_id" uuid,
  "session_id" uuid,
  "redirect_uri" text,
  "expires_at" timestamptz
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
    redirect_uri, expires_at, envelope_version, algorithm, key_version,
    ciphertext, data_nonce, data_tag, wrapped_key, wrapping_nonce, wrapping_tag
  ) VALUES (
    proposed_transaction_id, target_workspace_id, target_actor_id,
    target_installation_id, target_session_id, target_state_hash,
    target_redirect_uri, target_expires_at, target_envelope_version,
    target_algorithm, target_key_version, target_ciphertext, target_data_nonce,
    target_data_tag, target_wrapped_key, target_wrapping_nonce, target_wrapping_tag
  );

  UPDATE public.connector_installations AS installation
  SET status = 'authorizing', revision = revision + 1, updated_at = pg_catalog.clock_timestamp()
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
CREATE FUNCTION "public"."connector_oauth_transaction_consume"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_session_id" uuid,
  "target_state_hash" text
)
RETURNS TABLE (
  "id" uuid,
  "installation_id" uuid,
  "redirect_uri" text,
  "envelope_version" integer,
  "algorithm" text,
  "key_version" text,
  "ciphertext" text,
  "data_nonce" text,
  "data_tag" text,
  "wrapped_key" text,
  "wrapping_nonce" text,
  "wrapping_tag" text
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
    transaction.envelope_version, transaction.algorithm, transaction.key_version,
    transaction.ciphertext, transaction.data_nonce, transaction.data_tag,
    transaction.wrapped_key, transaction.wrapping_nonce, transaction.wrapping_tag
  FROM private.connector_oauth_transactions AS transaction
  WHERE transaction.id = consumed_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_oauth_transaction_create(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, integer, text,
  text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_oauth_transaction_consume(
  uuid, uuid, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_oauth_transaction_create(
  uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, integer, text,
  text, text, text, text, text, text, text
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_oauth_transaction_consume(
  uuid, uuid, uuid, text
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
