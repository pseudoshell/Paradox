ALTER TABLE public.connector_catalog
  ADD COLUMN owner_workspace_id uuid,
  ADD COLUMN created_by_actor_id uuid;

ALTER TABLE public.connector_catalog
  ADD CONSTRAINT connector_catalog_owner_pair_check CHECK (
    (owner_workspace_id IS NULL AND created_by_actor_id IS NULL)
    OR (owner_workspace_id IS NOT NULL AND created_by_actor_id IS NOT NULL)
  ),
  ADD CONSTRAINT connector_catalog_owner_membership_fk
    FOREIGN KEY (owner_workspace_id, created_by_actor_id)
    REFERENCES public.memberships(workspace_id, actor_id)
    ON DELETE RESTRICT;

CREATE INDEX connector_catalog_owner_id_idx
  ON public.connector_catalog(owner_workspace_id, id)
  WHERE owner_workspace_id IS NOT NULL;

DROP POLICY connector_catalog_select_enabled ON public.connector_catalog;
CREATE POLICY connector_catalog_select_enabled
  ON public.connector_catalog FOR SELECT TO authenticated
  USING (
    enabled = true
    AND (
      owner_workspace_id IS NULL
      OR (SELECT private.is_workspace_member(owner_workspace_id))
    )
  );

CREATE FUNCTION private.connector_catalog_scope_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  catalog_workspace_id uuid;
BEGIN
  SELECT catalog.owner_workspace_id
  INTO catalog_workspace_id
  FROM public.connector_catalog AS catalog
  WHERE catalog.id = NEW.catalog_id;

  IF NOT FOUND OR (
    catalog_workspace_id IS NOT NULL
    AND catalog_workspace_id <> NEW.workspace_id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Connector catalog ownership does not match the installation workspace.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.connector_catalog_scope_guard()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER connector_installations_catalog_scope_guard
  BEFORE INSERT OR UPDATE OF workspace_id, catalog_id
  ON public.connector_installations
  FOR EACH ROW
  EXECUTE FUNCTION private.connector_catalog_scope_guard();

CREATE OR REPLACE FUNCTION public.connector_catalog_list(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_after_id text DEFAULT NULL,
  target_limit integer DEFAULT 51
)
RETURNS SETOF public.connector_catalog
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 101
    OR (target_after_id IS NOT NULL AND (
      char_length(target_after_id) NOT BETWEEN 2 AND 64
      OR target_after_id !~ '^[a-z0-9][a-z0-9_-]*$'
    ))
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
  SELECT catalog.* FROM public.connector_catalog AS catalog
  WHERE catalog.enabled = true
    AND (catalog.owner_workspace_id IS NULL OR catalog.owner_workspace_id = target_workspace_id)
    AND (target_after_id IS NULL OR catalog.id > target_after_id)
  ORDER BY catalog.id ASC
  LIMIT target_limit;
END;
$$;

CREATE FUNCTION public.connector_register_custom(
  target_workspace_id uuid,
  target_actor_id uuid,
  proposed_catalog_id text,
  proposed_installation_id uuid,
  proposed_credential_id uuid,
  proposed_audit_event_id uuid,
  target_idempotency_key text,
  target_request_hash text,
  target_display_name text,
  target_description text,
  target_endpoint_url text,
  target_auth_type text,
  target_scopes jsonb,
  target_hint text,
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
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  existing_installation_id uuid;
  existing_request_hash text;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR proposed_catalog_id !~ '^custom_[0-9a-f]{32}$'
    OR substring(proposed_installation_id::text from 15 for 1) <> '7'
    OR target_idempotency_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR target_request_hash !~ '^[0-9a-f]{64}$'
    OR char_length(target_display_name) NOT BETWEEN 1 AND 120
    OR char_length(target_description) NOT BETWEEN 1 AND 500
    OR char_length(target_endpoint_url) NOT BETWEEN 9 AND 2048
    OR target_endpoint_url !~ '^https://[^[:space:]]+$'
    OR target_auth_type NOT IN ('api-key', 'none', 'oauth')
    OR jsonb_typeof(target_scopes) <> 'array'
    OR jsonb_array_length(target_scopes) > 50
    OR octet_length(target_scopes::text) > 8192
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(target_scopes) AS scope(value)
      WHERE jsonb_typeof(scope.value) <> 'string'
        OR char_length(scope.value #>> '{}') NOT BETWEEN 1 AND 160
    )
    OR ((target_auth_type = 'api-key') <> (proposed_credential_id IS NOT NULL))
    OR ((target_auth_type = 'api-key') <> (proposed_audit_event_id IS NOT NULL))
    OR (target_auth_type = 'api-key' AND (
      substring(proposed_credential_id::text from 15 for 1) <> '7'
      OR substring(proposed_audit_event_id::text from 15 for 1) <> '7'
      OR target_envelope_version <> 1 OR target_algorithm <> 'A256GCM'
      OR char_length(target_key_version) NOT BETWEEN 1 AND 32
      OR octet_length(target_ciphertext) NOT BETWEEN 1 AND 131072
      OR target_data_nonce IS NULL OR target_data_tag IS NULL
      OR target_wrapped_key IS NULL OR target_wrapping_nonce IS NULL
      OR target_wrapping_tag IS NULL
    ))
    OR (target_auth_type <> 'api-key' AND (
      target_hint IS NOT NULL OR target_envelope_version IS NOT NULL
      OR target_algorithm IS NOT NULL OR target_key_version IS NOT NULL
      OR target_ciphertext IS NOT NULL OR target_data_nonce IS NOT NULL
      OR target_data_tag IS NOT NULL OR target_wrapped_key IS NOT NULL
      OR target_wrapping_nonce IS NOT NULL OR target_wrapping_tag IS NOT NULL
    ))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Custom connector registration is invalid.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
      AND membership.role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Custom connector registration is not permitted.';
  END IF;

  SELECT installation.id, installation.request_hash
  INTO existing_installation_id, existing_request_hash
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.created_by_actor_id = target_actor_id
    AND installation.idempotency_key = target_idempotency_key;
  IF FOUND THEN
    IF existing_request_hash <> target_request_hash THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Custom connector registration conflicts with an existing command.';
    END IF;
    RETURN QUERY SELECT installation.*
      FROM public.connector_installations AS installation
      WHERE installation.workspace_id = target_workspace_id
        AND installation.id = existing_installation_id;
    RETURN;
  END IF;

  INSERT INTO public.connector_catalog (
    id, display_name, description, category, auth_type,
    default_endpoint_url, default_scopes, owner_workspace_id,
    created_by_actor_id
  ) VALUES (
    proposed_catalog_id, target_display_name, target_description, 'custom',
    target_auth_type, target_endpoint_url, target_scopes,
    target_workspace_id, target_actor_id
  );

  IF target_auth_type = 'api-key' THEN
    INSERT INTO private.credentials (
      id, workspace_id, created_by_actor_id, purpose, provider, label,
      hint, scopes, envelope_version, algorithm, key_version, ciphertext,
      data_nonce, data_tag, wrapped_key, wrapping_nonce, wrapping_tag
    ) VALUES (
      proposed_credential_id, target_workspace_id, target_actor_id,
      'connector-api-key', proposed_catalog_id,
      target_display_name || ' API key', target_hint, '[]'::jsonb,
      target_envelope_version, target_algorithm, target_key_version,
      target_ciphertext, target_data_nonce, target_data_tag,
      target_wrapped_key, target_wrapping_nonce, target_wrapping_tag
    );
    INSERT INTO private.credential_audit_events (
      id, workspace_id, credential_id, actor_id, purpose, action, outcome, metadata
    ) VALUES (
      proposed_audit_event_id, target_workspace_id, proposed_credential_id,
      target_actor_id, 'connector-api-key', 'created', 'succeeded',
      jsonb_build_object('provider', proposed_catalog_id, 'key_version', target_key_version)
    );
  END IF;

  INSERT INTO public.connector_installations (
    id, workspace_id, created_by_actor_id, catalog_id, credential_id,
    status, auth_type, endpoint_url, catalog_config_version,
    selected_capabilities, configuration, idempotency_key, request_hash
  ) VALUES (
    proposed_installation_id, target_workspace_id, target_actor_id,
    proposed_catalog_id, proposed_credential_id, 'pending', target_auth_type,
    target_endpoint_url, 1, '[]'::jsonb,
    jsonb_build_object('custom', true), target_idempotency_key, target_request_hash
  );

  RETURN QUERY SELECT installation.*
    FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = proposed_installation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.connector_register_custom(
  uuid, uuid, text, uuid, uuid, uuid, text, text, text, text, text, text,
  jsonb, text, integer, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_register_custom(
  uuid, uuid, text, uuid, uuid, uuid, text, text, text, text, text, text,
  jsonb, text, integer, text, text, text, text, text, text, text, text
) TO service_role;
GRANT INSERT ON TABLE public.connector_catalog TO service_role;

CREATE OR REPLACE FUNCTION public.connector_tool_authorize(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_installation_id uuid,
  target_tool_name text,
  target_schema_hash text
)
RETURNS SETOF public.connector_tools
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.memberships AS membership
      WHERE membership.workspace_id = target_workspace_id
        AND membership.actor_id = target_actor_id
        AND membership.status = 'active'
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector tool execution is not permitted.';
  END IF;
  IF char_length(target_tool_name) NOT BETWEEN 1 AND 128
    OR target_tool_name !~ '^[A-Za-z0-9_.-]+$'
    OR target_schema_hash !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector tool execution input is invalid.';
  END IF;

  RETURN QUERY
  SELECT tool.* FROM public.connector_tools AS tool
  JOIN public.connector_installations AS installation
    ON installation.workspace_id = tool.workspace_id
    AND installation.id = tool.installation_id
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND tool.name = target_tool_name
    AND tool.schema_hash = target_schema_hash
    AND tool.enabled = true
    AND installation.auth_type IN ('api-key', 'none', 'oauth')
    AND installation.status IN ('active', 'degraded')
    AND installation.last_tool_sync_at IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0007', MESSAGE = 'Connector tool is not allowlisted.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.connector_tools_replace(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_session_id uuid,
  target_installation_id uuid,
  target_tools jsonb,
  target_discovered_at timestamptz
)
RETURNS SETOF public.connector_tools
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.connector_session_matches_actor(target_session_id, target_actor_id)
    OR NOT EXISTS (
      SELECT 1 FROM public.memberships AS membership
      WHERE membership.workspace_id = target_workspace_id
        AND membership.actor_id = target_actor_id
        AND membership.status = 'active'
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector tool synchronization is not permitted.';
  END IF;
  IF target_discovered_at IS NULL
    OR target_discovered_at > pg_catalog.clock_timestamp() + interval '1 minute'
    OR target_discovered_at < pg_catalog.clock_timestamp() - interval '10 minutes'
    OR jsonb_typeof(target_tools) <> 'array'
    OR jsonb_array_length(target_tools) > 50
    OR octet_length(target_tools::text) > 2097152
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(target_tools) AS item(value)
      WHERE jsonb_typeof(item.value) <> 'object'
        OR NOT (item.value ?& ARRAY[
          'annotations', 'description', 'input_schema', 'name',
          'output_schema', 'schema_hash', 'title'
        ]::text[])
        OR item.value - ARRAY[
          'annotations', 'description', 'input_schema', 'name',
          'output_schema', 'schema_hash', 'title'
        ]::text[] <> '{}'::jsonb
        OR item.value->>'name' IS NULL
        OR char_length(item.value->>'name') NOT BETWEEN 1 AND 128
        OR item.value->>'name' !~ '^[A-Za-z0-9_.-]+$'
        OR jsonb_typeof(item.value->'description') <> 'string'
        OR char_length(item.value->>'description') > 2000
        OR (item.value->'title' <> 'null'::jsonb AND (
          jsonb_typeof(item.value->'title') <> 'string'
          OR char_length(item.value->>'title') NOT BETWEEN 1 AND 200
        ))
        OR jsonb_typeof(item.value->'input_schema') <> 'object'
        OR item.value->'input_schema'->>'type' <> 'object'
        OR octet_length((item.value->'input_schema')::text) > 32768
        OR (item.value->'output_schema' <> 'null'::jsonb AND (
          jsonb_typeof(item.value->'output_schema') <> 'object'
          OR octet_length((item.value->'output_schema')::text) > 32768
        ))
        OR jsonb_typeof(item.value->'annotations') <> 'object'
        OR octet_length((item.value->'annotations')::text) > 4096
        OR item.value->>'schema_hash' !~ '^[0-9a-f]{64}$'
    )
    OR (SELECT count(*) FROM jsonb_array_elements(target_tools)) <>
       (SELECT count(DISTINCT item.value->>'name')
        FROM jsonb_array_elements(target_tools) AS item(value))
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector tool synchronization input is invalid.';
  END IF;

  PERFORM 1 FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND (
      (installation.auth_type = 'oauth' AND installation.status IN ('active', 'degraded'))
      OR (installation.auth_type IN ('api-key', 'none')
        AND installation.status IN ('pending', 'active', 'degraded'))
    )
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connector installation is unavailable.';
  END IF;

  DELETE FROM public.connector_tools AS tool
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(target_tools) AS incoming(value)
      WHERE incoming.value->>'name' = tool.name
    );

  INSERT INTO public.connector_tools (
    workspace_id, installation_id, name, title, description, input_schema,
    output_schema, annotations, schema_hash, discovered_at
  )
  SELECT target_workspace_id, target_installation_id,
    item.value->>'name', NULLIF(item.value->>'title', ''),
    item.value->>'description', item.value->'input_schema',
    CASE WHEN item.value->'output_schema' = 'null'::jsonb
      THEN NULL ELSE item.value->'output_schema' END,
    item.value->'annotations', item.value->>'schema_hash', target_discovered_at
  FROM jsonb_array_elements(target_tools) AS item(value)
  ON CONFLICT (workspace_id, installation_id, name) DO UPDATE
  SET title = EXCLUDED.title, description = EXCLUDED.description,
    input_schema = EXCLUDED.input_schema, output_schema = EXCLUDED.output_schema,
    annotations = EXCLUDED.annotations, schema_hash = EXCLUDED.schema_hash,
    enabled = true, discovered_at = EXCLUDED.discovered_at,
    updated_at = pg_catalog.clock_timestamp();

  UPDATE public.connector_installations AS installation
  SET last_tool_sync_at = target_discovered_at,
    status = CASE WHEN installation.auth_type IN ('api-key', 'none')
      THEN 'active' ELSE installation.status END,
    failure_code = CASE WHEN installation.auth_type IN ('api-key', 'none')
      THEN NULL ELSE installation.failure_code END,
    failure_summary = CASE WHEN installation.auth_type IN ('api-key', 'none')
      THEN NULL ELSE installation.failure_summary END,
    revision = revision + 1,
    updated_at = pg_catalog.clock_timestamp()
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  RETURN QUERY SELECT tool.* FROM public.connector_tools AS tool
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND tool.enabled = true
  ORDER BY tool.name;
END;
$$;

REVOKE ALL ON FUNCTION public.connector_tool_authorize(uuid, uuid, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_tool_authorize(uuid, uuid, uuid, uuid, text, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.connector_tools_replace(uuid, uuid, uuid, uuid, jsonb, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_tools_replace(uuid, uuid, uuid, uuid, jsonb, timestamptz)
  TO service_role;

NOTIFY pgrst, 'reload schema';
