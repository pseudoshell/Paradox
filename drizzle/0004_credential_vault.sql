CREATE SCHEMA IF NOT EXISTS "private";
--> statement-breakpoint
CREATE TABLE "private"."credential_audit_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"credential_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"action" text NOT NULL,
	"outcome" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_audit_id_uuid_v7_check" CHECK (substring("private"."credential_audit_events"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "credential_audit_purpose_check" CHECK ("private"."credential_audit_events"."purpose" in ('connector-api-key', 'model-provider-key', 'oauth-access-token', 'oauth-refresh-token', 'search-provider-key', 'webhook-secret')),
	CONSTRAINT "credential_audit_action_check" CHECK ("private"."credential_audit_events"."action" in ('created', 'resolved', 'revoked', 'rotated')),
	CONSTRAINT "credential_audit_outcome_check" CHECK ("private"."credential_audit_events"."outcome" in ('succeeded')),
	CONSTRAINT "credential_audit_metadata_object_check" CHECK (jsonb_typeof("private"."credential_audit_events"."metadata") = 'object'),
	CONSTRAINT "credential_audit_metadata_size_check" CHECK (octet_length(("private"."credential_audit_events"."metadata")::text) <= 4096)
);
--> statement-breakpoint
ALTER TABLE "private"."credential_audit_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "private"."credentials" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by_actor_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"hint" text,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"envelope_version" integer NOT NULL,
	"algorithm" text NOT NULL,
	"key_version" text NOT NULL,
	"ciphertext" text NOT NULL,
	"data_nonce" text NOT NULL,
	"data_tag" text NOT NULL,
	"wrapped_key" text NOT NULL,
	"wrapping_nonce" text NOT NULL,
	"wrapping_tag" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credentials_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "credentials_id_uuid_v7_check" CHECK (substring("private"."credentials"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "credentials_purpose_check" CHECK ("private"."credentials"."purpose" in ('connector-api-key', 'model-provider-key', 'oauth-access-token', 'oauth-refresh-token', 'search-provider-key', 'webhook-secret')),
	CONSTRAINT "credentials_status_check" CHECK ("private"."credentials"."status" in ('active', 'revoked')),
	CONSTRAINT "credentials_provider_length_check" CHECK (char_length("private"."credentials"."provider") between 1 and 80),
	CONSTRAINT "credentials_label_length_check" CHECK (char_length("private"."credentials"."label") between 1 and 120),
	CONSTRAINT "credentials_hint_length_check" CHECK ("private"."credentials"."hint" is null or char_length("private"."credentials"."hint") <= 32),
	CONSTRAINT "credentials_scopes_array_check" CHECK (jsonb_typeof("private"."credentials"."scopes") = 'array'),
	CONSTRAINT "credentials_scopes_size_check" CHECK (octet_length(("private"."credentials"."scopes")::text) <= 8192),
	CONSTRAINT "credentials_envelope_version_check" CHECK ("private"."credentials"."envelope_version" > 0),
	CONSTRAINT "credentials_algorithm_check" CHECK ("private"."credentials"."algorithm" = 'A256GCM'),
	CONSTRAINT "credentials_key_version_length_check" CHECK (char_length("private"."credentials"."key_version") between 1 and 32),
	CONSTRAINT "credentials_ciphertext_size_check" CHECK (octet_length("private"."credentials"."ciphertext") between 1 and 131072),
	CONSTRAINT "credentials_envelope_component_size_check" CHECK (octet_length("private"."credentials"."data_nonce") between 1 and 64
        and octet_length("private"."credentials"."data_tag") between 1 and 64
        and octet_length("private"."credentials"."wrapped_key") between 1 and 128
        and octet_length("private"."credentials"."wrapping_nonce") between 1 and 64
        and octet_length("private"."credentials"."wrapping_tag") between 1 and 64),
	CONSTRAINT "credentials_revocation_state_check" CHECK (("private"."credentials"."status" = 'active' and "private"."credentials"."revoked_at" is null)
        or ("private"."credentials"."status" = 'revoked' and "private"."credentials"."revoked_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "private"."credentials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "private"."credential_audit_events" ADD CONSTRAINT "credential_audit_workspace_credential_fk" FOREIGN KEY ("workspace_id","credential_id") REFERENCES "private"."credentials"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."credential_audit_events" ADD CONSTRAINT "credential_audit_workspace_actor_membership_fk" FOREIGN KEY ("workspace_id","actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private"."credentials" ADD CONSTRAINT "credentials_workspace_creator_membership_fk" FOREIGN KEY ("workspace_id","created_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credential_audit_workspace_credential_idx" ON "private"."credential_audit_events" USING btree ("workspace_id","credential_id","occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "credential_audit_workspace_occurred_idx" ON "private"."credential_audit_events" USING btree ("workspace_id","occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "credential_audit_workspace_actor_idx" ON "private"."credential_audit_events" USING btree ("workspace_id","actor_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "credentials_workspace_status_updated_idx" ON "private"."credentials" USING btree ("workspace_id","status","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "credentials_workspace_provider_idx" ON "private"."credentials" USING btree ("workspace_id","purpose","provider","status");--> statement-breakpoint
CREATE INDEX "credentials_workspace_creator_idx" ON "private"."credentials" USING btree ("workspace_id","created_by_actor_id");--> statement-breakpoint

ALTER TABLE "private"."credentials" FORCE ROW LEVEL SECURITY;
ALTER TABLE "private"."credential_audit_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

REVOKE ALL ON TABLE
  "private"."credentials",
  "private"."credential_audit_events"
FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE
  ON TABLE "private"."credentials"
  TO service_role;
GRANT SELECT, INSERT
  ON TABLE "private"."credential_audit_events"
  TO service_role;
--> statement-breakpoint

CREATE FUNCTION "public"."vault_create_credential"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "proposed_credential_id" uuid,
  "proposed_audit_event_id" uuid,
  "target_purpose" text,
  "target_provider" text,
  "target_label" text,
  "target_hint" text,
  "target_scopes" jsonb,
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
  "created_by_actor_id" uuid,
  "purpose" text,
  "provider" text,
  "label" text,
  "status" text,
  "hint" text,
  "scopes" jsonb,
  "key_version" text,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz,
  "updated_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
      AND membership.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  INSERT INTO private.credentials (
    id,
    workspace_id,
    created_by_actor_id,
    purpose,
    provider,
    label,
    hint,
    scopes,
    envelope_version,
    algorithm,
    key_version,
    ciphertext,
    data_nonce,
    data_tag,
    wrapped_key,
    wrapping_nonce,
    wrapping_tag
  )
  VALUES (
    proposed_credential_id,
    target_workspace_id,
    target_actor_id,
    target_purpose,
    target_provider,
    target_label,
    target_hint,
    target_scopes,
    target_envelope_version,
    target_algorithm,
    target_key_version,
    target_ciphertext,
    target_data_nonce,
    target_data_tag,
    target_wrapped_key,
    target_wrapping_nonce,
    target_wrapping_tag
  );

  INSERT INTO private.credential_audit_events (
    id,
    workspace_id,
    credential_id,
    actor_id,
    purpose,
    action,
    outcome,
    metadata
  )
  VALUES (
    proposed_audit_event_id,
    target_workspace_id,
    proposed_credential_id,
    target_actor_id,
    target_purpose,
    'created',
    'succeeded',
    jsonb_build_object(
      'provider',
      target_provider,
      'key_version',
      target_key_version
    )
  );

  RETURN QUERY
  SELECT
    credential.id,
    credential.workspace_id,
    credential.created_by_actor_id,
    credential.purpose,
    credential.provider,
    credential.label,
    credential.status,
    credential.hint,
    credential.scopes,
    credential.key_version,
    credential.last_used_at,
    credential.revoked_at,
    credential.created_at,
    credential.updated_at
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = proposed_credential_id;
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."vault_list_credentials"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_limit" integer DEFAULT 50
)
RETURNS TABLE (
  "id" uuid,
  "workspace_id" uuid,
  "created_by_actor_id" uuid,
  "purpose" text,
  "provider" text,
  "label" text,
  "status" text,
  "hint" text,
  "scopes" jsonb,
  "key_version" text,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz,
  "updated_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit IS NULL OR target_limit < 1 OR target_limit > 100 OR NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT
    credential.id,
    credential.workspace_id,
    credential.created_by_actor_id,
    credential.purpose,
    credential.provider,
    credential.label,
    credential.status,
    credential.hint,
    credential.scopes,
    credential.key_version,
    credential.last_used_at,
    credential.revoked_at,
    credential.created_at,
    credential.updated_at
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
  ORDER BY credential.updated_at DESC, credential.id DESC
  LIMIT target_limit;
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."vault_resolve_credential"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_credential_id" uuid,
  "proposed_audit_event_id" uuid,
  "expected_purpose" text
)
RETURNS TABLE (
  "credential_id" uuid,
  "purpose" text,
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
  resolved_credential private.credentials%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  SELECT credential.*
  INTO STRICT resolved_credential
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id
    AND credential.purpose = expected_purpose
    AND credential.status = 'active'
  FOR UPDATE;

  UPDATE private.credentials AS credential
  SET
    last_used_at = now(),
    updated_at = now()
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id;

  INSERT INTO private.credential_audit_events (
    id,
    workspace_id,
    credential_id,
    actor_id,
    purpose,
    action,
    outcome,
    metadata
  )
  VALUES (
    proposed_audit_event_id,
    target_workspace_id,
    target_credential_id,
    target_actor_id,
    resolved_credential.purpose,
    'resolved',
    'succeeded',
    jsonb_build_object(
      'provider',
      resolved_credential.provider,
      'key_version',
      resolved_credential.key_version
    )
  );

  RETURN QUERY
  SELECT
    resolved_credential.id,
    resolved_credential.purpose,
    resolved_credential.envelope_version,
    resolved_credential.algorithm,
    resolved_credential.key_version,
    resolved_credential.ciphertext,
    resolved_credential.data_nonce,
    resolved_credential.data_tag,
    resolved_credential.wrapped_key,
    resolved_credential.wrapping_nonce,
    resolved_credential.wrapping_tag;
EXCEPTION
  WHEN no_data_found THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."vault_rotate_credential"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_credential_id" uuid,
  "proposed_audit_event_id" uuid,
  "expected_purpose" text,
  "target_hint" text,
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
  "created_by_actor_id" uuid,
  "purpose" text,
  "provider" text,
  "label" text,
  "status" text,
  "hint" text,
  "scopes" jsonb,
  "key_version" text,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz,
  "updated_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  updated_rows integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
      AND membership.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  UPDATE private.credentials AS credential
  SET
    hint = target_hint,
    envelope_version = target_envelope_version,
    algorithm = target_algorithm,
    key_version = target_key_version,
    ciphertext = target_ciphertext,
    data_nonce = target_data_nonce,
    data_tag = target_data_tag,
    wrapped_key = target_wrapped_key,
    wrapping_nonce = target_wrapping_nonce,
    wrapping_tag = target_wrapping_tag,
    updated_at = now()
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id
    AND credential.purpose = expected_purpose
    AND credential.status = 'active';

  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  IF updated_rows <> 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  INSERT INTO private.credential_audit_events (
    id,
    workspace_id,
    credential_id,
    actor_id,
    purpose,
    action,
    outcome,
    metadata
  )
  VALUES (
    proposed_audit_event_id,
    target_workspace_id,
    target_credential_id,
    target_actor_id,
    expected_purpose,
    'rotated',
    'succeeded',
    jsonb_build_object('key_version', target_key_version)
  );

  RETURN QUERY
  SELECT
    credential.id,
    credential.workspace_id,
    credential.created_by_actor_id,
    credential.purpose,
    credential.provider,
    credential.label,
    credential.status,
    credential.hint,
    credential.scopes,
    credential.key_version,
    credential.last_used_at,
    credential.revoked_at,
    credential.created_at,
    credential.updated_at
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id;
END;
$$;--> statement-breakpoint

CREATE FUNCTION "public"."vault_revoke_credential"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_credential_id" uuid,
  "proposed_audit_event_id" uuid
)
RETURNS TABLE (
  "id" uuid,
  "workspace_id" uuid,
  "created_by_actor_id" uuid,
  "purpose" text,
  "provider" text,
  "label" text,
  "status" text,
  "hint" text,
  "scopes" jsonb,
  "key_version" text,
  "last_used_at" timestamptz,
  "revoked_at" timestamptz,
  "created_at" timestamptz,
  "updated_at" timestamptz
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  resolved_credential private.credentials%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
      AND membership.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  SELECT credential.*
  INTO STRICT resolved_credential
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id
  FOR UPDATE;

  IF resolved_credential.status = 'active' THEN
    UPDATE private.credentials AS credential
    SET
      status = 'revoked',
      revoked_at = now(),
      updated_at = now()
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = target_credential_id;

    INSERT INTO private.credential_audit_events (
      id,
      workspace_id,
      credential_id,
      actor_id,
      purpose,
      action,
      outcome,
      metadata
    )
    VALUES (
      proposed_audit_event_id,
      target_workspace_id,
      target_credential_id,
      target_actor_id,
      resolved_credential.purpose,
      'revoked',
      'succeeded',
      jsonb_build_object('provider', resolved_credential.provider)
    );
  END IF;

  RETURN QUERY
  SELECT
    credential.id,
    credential.workspace_id,
    credential.created_by_actor_id,
    credential.purpose,
    credential.provider,
    credential.label,
    credential.status,
    credential.hint,
    credential.scopes,
    credential.key_version,
    credential.last_used_at,
    credential.revoked_at,
    credential.created_at,
    credential.updated_at
  FROM private.credentials AS credential
  WHERE credential.workspace_id = target_workspace_id
    AND credential.id = target_credential_id;
EXCEPTION
  WHEN no_data_found THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION
  "public"."vault_create_credential"(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, integer, text, text, text, text, text, text, text, text),
  "public"."vault_list_credentials"(uuid, uuid, integer),
  "public"."vault_resolve_credential"(uuid, uuid, uuid, uuid, text),
  "public"."vault_rotate_credential"(uuid, uuid, uuid, uuid, text, text, integer, text, text, text, text, text, text, text, text),
  "public"."vault_revoke_credential"(uuid, uuid, uuid, uuid)
FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION
  "public"."vault_create_credential"(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, integer, text, text, text, text, text, text, text, text),
  "public"."vault_list_credentials"(uuid, uuid, integer),
  "public"."vault_resolve_credential"(uuid, uuid, uuid, uuid, text),
  "public"."vault_rotate_credential"(uuid, uuid, uuid, uuid, text, text, integer, text, text, text, text, text, text, text, text),
  "public"."vault_revoke_credential"(uuid, uuid, uuid, uuid)
TO service_role;
--> statement-breakpoint

NOTIFY pgrst, 'reload schema';
