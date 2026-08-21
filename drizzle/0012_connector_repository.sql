CREATE TABLE "public"."connector_catalog" (
  "id" text PRIMARY KEY NOT NULL,
  "display_name" text NOT NULL,
  "description" text NOT NULL,
  "category" text NOT NULL,
  "auth_type" text NOT NULL,
  "default_endpoint_url" text NOT NULL,
  "allowed_capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "default_scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "config_version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "connector_catalog_id_check"
    CHECK (char_length("id") BETWEEN 2 AND 64 AND "id" ~ '^[a-z0-9][a-z0-9_-]*$'),
  CONSTRAINT "connector_catalog_display_name_check"
    CHECK (char_length("display_name") BETWEEN 1 AND 120),
  CONSTRAINT "connector_catalog_description_check"
    CHECK (char_length("description") BETWEEN 1 AND 500),
  CONSTRAINT "connector_catalog_category_check"
    CHECK (char_length("category") BETWEEN 1 AND 64 AND "category" ~ '^[a-z][a-z0-9-]*$'),
  CONSTRAINT "connector_catalog_auth_type_check"
    CHECK ("auth_type" IN ('api-key', 'none', 'oauth')),
  CONSTRAINT "connector_catalog_endpoint_check"
    CHECK (char_length("default_endpoint_url") BETWEEN 9 AND 2048 AND "default_endpoint_url" ~ '^https://[^[:space:]]+$'),
  CONSTRAINT "connector_catalog_capabilities_check"
    CHECK (jsonb_typeof("allowed_capabilities") = 'array' AND jsonb_array_length("allowed_capabilities") <= 50 AND octet_length("allowed_capabilities"::text) <= 8192),
  CONSTRAINT "connector_catalog_scopes_check"
    CHECK (jsonb_typeof("default_scopes") = 'array' AND jsonb_array_length("default_scopes") <= 50 AND octet_length("default_scopes"::text) <= 8192),
  CONSTRAINT "connector_catalog_config_version_check"
    CHECK ("config_version" > 0)
);
--> statement-breakpoint
CREATE INDEX "connector_catalog_enabled_id_idx"
  ON "public"."connector_catalog" ("enabled", "id")
  WHERE "enabled" = true;
--> statement-breakpoint
CREATE TABLE "public"."connector_installations" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "created_by_actor_id" uuid NOT NULL,
  "catalog_id" text NOT NULL,
  "credential_id" uuid,
  "status" text DEFAULT 'pending' NOT NULL,
  "auth_type" text NOT NULL,
  "endpoint_url" text NOT NULL,
  "catalog_config_version" integer NOT NULL,
  "selected_capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "idempotency_key" text NOT NULL,
  "request_hash" text NOT NULL,
  "last_health_check_at" timestamptz,
  "last_tool_sync_at" timestamptz,
  "failure_code" text,
  "failure_summary" text,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "connector_installations_workspace_id_id_unique" UNIQUE("workspace_id", "id"),
  CONSTRAINT "connector_installations_actor_idempotency_unique" UNIQUE("workspace_id", "created_by_actor_id", "idempotency_key"),
  CONSTRAINT "connector_installations_workspace_creator_membership_fk"
    FOREIGN KEY ("workspace_id", "created_by_actor_id")
    REFERENCES "public"."memberships"("workspace_id", "actor_id")
    ON DELETE RESTRICT,
  CONSTRAINT "connector_installations_catalog_fk"
    FOREIGN KEY ("catalog_id")
    REFERENCES "public"."connector_catalog"("id")
    ON DELETE RESTRICT,
  CONSTRAINT "connector_installations_workspace_credential_fk"
    FOREIGN KEY ("workspace_id", "credential_id")
    REFERENCES "private"."credentials"("workspace_id", "id")
    ON DELETE RESTRICT,
  CONSTRAINT "connector_installations_id_uuid_v7_check"
    CHECK (substring("id"::text from 15 for 1) = '7'),
  CONSTRAINT "connector_installations_status_check"
    CHECK ("status" IN ('pending', 'authorizing', 'active', 'degraded', 'reauth_required', 'disabled', 'revoking', 'revoked', 'failed')),
  CONSTRAINT "connector_installations_auth_type_check"
    CHECK ("auth_type" IN ('api-key', 'none', 'oauth')),
  CONSTRAINT "connector_installations_credential_check"
    CHECK ("credential_id" IS NULL OR "auth_type" IN ('api-key', 'oauth')),
  CONSTRAINT "connector_installations_endpoint_check"
    CHECK (char_length("endpoint_url") BETWEEN 9 AND 2048 AND "endpoint_url" ~ '^https://[^[:space:]]+$'),
  CONSTRAINT "connector_installations_catalog_version_check"
    CHECK ("catalog_config_version" > 0),
  CONSTRAINT "connector_installations_capabilities_check"
    CHECK (jsonb_typeof("selected_capabilities") = 'array' AND jsonb_array_length("selected_capabilities") <= 50 AND octet_length("selected_capabilities"::text) <= 8192),
  CONSTRAINT "connector_installations_configuration_check"
    CHECK (jsonb_typeof("configuration") = 'object' AND octet_length("configuration"::text) <= 16384),
  CONSTRAINT "connector_installations_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "connector_installations_idempotency_key_check"
    CHECK ("idempotency_key" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT "connector_installations_request_hash_check"
    CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "connector_installations_failure_code_check"
    CHECK ("failure_code" IS NULL OR char_length("failure_code") BETWEEN 1 AND 80),
  CONSTRAINT "connector_installations_failure_summary_check"
    CHECK ("failure_summary" IS NULL OR char_length("failure_summary") BETWEEN 1 AND 500),
  CONSTRAINT "connector_installations_revoked_state_check"
    CHECK (("status" = 'revoked') = ("revoked_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "connector_installations_workspace_catalog_active_unique"
  ON "public"."connector_installations" ("workspace_id", "catalog_id")
  WHERE "status" <> 'revoked';
CREATE INDEX "connector_installations_workspace_updated_idx"
  ON "public"."connector_installations" ("workspace_id", "updated_at" DESC, "id" DESC)
  WHERE "status" <> 'revoked';
CREATE INDEX "connector_installations_workspace_creator_idx"
  ON "public"."connector_installations" ("workspace_id", "created_by_actor_id");
CREATE INDEX "connector_installations_workspace_credential_idx"
  ON "public"."connector_installations" ("workspace_id", "credential_id")
  WHERE "credential_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "public"."connector_catalog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."connector_installations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.connector_catalog, public.connector_installations
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.connector_catalog, public.connector_installations
  TO authenticated;
GRANT SELECT ON TABLE public.connector_catalog TO service_role;
GRANT SELECT, INSERT ON TABLE public.connector_installations TO service_role;
CREATE POLICY "connector_catalog_select_enabled"
  ON "public"."connector_catalog"
  FOR SELECT
  TO authenticated
  USING (enabled = true);
CREATE POLICY "connector_installations_select_member"
  ON "public"."connector_installations"
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_workspace_member(connector_installations.workspace_id)));
--> statement-breakpoint
CREATE FUNCTION "public"."connector_catalog_list"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_after_id" text DEFAULT NULL,
  "target_limit" integer DEFAULT 51
)
RETURNS SETOF public.connector_catalog
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR (
      target_after_id IS NOT NULL
      AND (
        char_length(target_after_id) NOT BETWEEN 2 AND 64
        OR target_after_id !~ '^[a-z0-9][a-z0-9_-]*$'
      )
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector catalog request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT catalog.*
  FROM public.connector_catalog AS catalog
  WHERE catalog.enabled = true
    AND (target_after_id IS NULL OR catalog.id > target_after_id)
  ORDER BY catalog.id ASC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."connector_installation_read"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_installation_id" uuid
)
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT installation.*
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND installation.status <> 'revoked';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connector installation was not found.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."connector_installation_list"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_limit" integer DEFAULT 51,
  "target_cursor_updated_at" timestamptz DEFAULT NULL,
  "target_cursor_id" uuid DEFAULT NULL
)
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR ((target_cursor_updated_at IS NULL) <> (target_cursor_id IS NULL))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector installation list request is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector access is not permitted.';
  END IF;

  RETURN QUERY
  SELECT installation.*
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.status <> 'revoked'
    AND (
      target_cursor_updated_at IS NULL
      OR (installation.updated_at, installation.id) < (target_cursor_updated_at, target_cursor_id)
    )
  ORDER BY installation.updated_at DESC, installation.id DESC
  LIMIT target_limit;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."connector_install"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "proposed_installation_id" uuid,
  "target_idempotency_key" text,
  "target_request_hash" text,
  "target_catalog_id" text,
  "target_credential_id" uuid,
  "target_selected_capabilities" jsonb,
  "target_configuration" jsonb
)
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  actor_role text;
  catalog_auth_type text;
  catalog_endpoint_url text;
  catalog_version integer;
  catalog_capabilities jsonb;
  inserted_installation_id uuid;
  existing_installation_id uuid;
  existing_request_hash text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR proposed_installation_id IS NULL OR target_idempotency_key IS NULL
    OR target_request_hash IS NULL OR target_catalog_id IS NULL
    OR target_selected_capabilities IS NULL OR target_configuration IS NULL
    OR substring(proposed_installation_id::text from 15 for 1) <> '7'
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR char_length(target_catalog_id) NOT BETWEEN 2 AND 64
    OR target_catalog_id !~ '^[a-z0-9][a-z0-9_-]*$'
    OR jsonb_typeof(target_selected_capabilities) <> 'array'
    OR jsonb_array_length(target_selected_capabilities) > 50
    OR octet_length(target_selected_capabilities::text) > 8192
    OR jsonb_typeof(target_configuration) <> 'object'
    OR octet_length(target_configuration::text) > 16384
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector installation is invalid.';
  END IF;

  SELECT membership.role
  INTO actor_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';
  IF NOT FOUND OR actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector installation is not permitted.';
  END IF;

  SELECT installation.id, installation.request_hash
  INTO existing_installation_id, existing_request_hash
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.created_by_actor_id = target_actor_id
    AND installation.idempotency_key = target_idempotency_key;
  IF FOUND THEN
    IF existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Connector installation conflicts with an existing command.';
    END IF;
    RETURN QUERY
    SELECT installation.*
    FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = existing_installation_id;
    RETURN;
  END IF;

  SELECT catalog.auth_type, catalog.default_endpoint_url,
    catalog.config_version, catalog.allowed_capabilities
  INTO catalog_auth_type, catalog_endpoint_url, catalog_version,
    catalog_capabilities
  FROM public.connector_catalog AS catalog
  WHERE catalog.id = target_catalog_id
    AND catalog.enabled = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connector catalog entry was not found.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(target_selected_capabilities) AS capability(value)
    WHERE jsonb_typeof(capability.value) <> 'string'
      OR capability.value #>> '{}' !~ '^[a-z][a-z0-9._:-]{0,79}$'
  ) OR (
    SELECT count(*) FROM jsonb_array_elements_text(target_selected_capabilities)
  ) <> (
    SELECT count(DISTINCT capability.value)
    FROM jsonb_array_elements_text(target_selected_capabilities) AS capability(value)
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(target_selected_capabilities) AS selected(capability)
    WHERE NOT (catalog_capabilities ? selected.capability)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Connector capability selection is invalid.';
  END IF;

  IF catalog_auth_type = 'none' AND target_credential_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Connector credential is invalid.';
  END IF;
  IF target_credential_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM private.credentials AS credential
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = target_credential_id
      AND credential.status = 'active'
      AND credential.provider = target_catalog_id
      AND (
        (catalog_auth_type = 'api-key' AND credential.purpose = 'connector-api-key')
        OR (catalog_auth_type = 'oauth' AND credential.purpose = 'oauth-access-token')
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Connector credential is invalid.';
  END IF;

  INSERT INTO public.connector_installations (
    id, workspace_id, created_by_actor_id, catalog_id, credential_id,
    status, auth_type, endpoint_url, catalog_config_version,
    selected_capabilities, configuration, idempotency_key, request_hash
  ) VALUES (
    proposed_installation_id, target_workspace_id, target_actor_id,
    target_catalog_id, target_credential_id, 'pending', catalog_auth_type,
    catalog_endpoint_url, catalog_version, target_selected_capabilities,
    target_configuration, target_idempotency_key, target_request_hash
  )
  ON CONFLICT ON CONSTRAINT connector_installations_actor_idempotency_unique DO NOTHING
  RETURNING connector_installations.id INTO inserted_installation_id;

  IF inserted_installation_id IS NULL THEN
    SELECT installation.id, installation.request_hash
    INTO existing_installation_id, existing_request_hash
    FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.created_by_actor_id = target_actor_id
      AND installation.idempotency_key = target_idempotency_key;
    IF NOT FOUND OR existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Connector installation conflicts with an existing command.';
    END IF;
    RETURN QUERY
    SELECT installation.*
    FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = existing_installation_id;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT installation.*
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = proposed_installation_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_catalog_list(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_installation_read(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_installation_list(uuid, uuid, integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_install(uuid, uuid, uuid, text, text, text, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_catalog_list(uuid, uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_installation_read(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_installation_list(uuid, uuid, integer, timestamptz, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_install(uuid, uuid, uuid, text, text, text, uuid, jsonb, jsonb) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
