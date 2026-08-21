CREATE TABLE public.connector_tools (
  workspace_id uuid NOT NULL,
  installation_id uuid NOT NULL,
  name text NOT NULL,
  title text,
  description text NOT NULL,
  input_schema jsonb NOT NULL,
  output_schema jsonb,
  annotations jsonb DEFAULT '{}'::jsonb NOT NULL,
  schema_hash text NOT NULL,
  enabled boolean DEFAULT true NOT NULL,
  discovered_at timestamptz NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT connector_tools_pkey
    PRIMARY KEY (workspace_id, installation_id, name),
  CONSTRAINT connector_tools_installation_fk
    FOREIGN KEY (workspace_id, installation_id)
    REFERENCES public.connector_installations(workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT connector_tools_name_check
    CHECK (char_length(name) BETWEEN 1 AND 128 AND name ~ '^[A-Za-z0-9_.-]+$'),
  CONSTRAINT connector_tools_title_check
    CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT connector_tools_description_check
    CHECK (char_length(description) <= 2000),
  CONSTRAINT connector_tools_input_schema_check
    CHECK (
      jsonb_typeof(input_schema) = 'object'
      AND input_schema->>'type' = 'object'
      AND octet_length(input_schema::text) <= 32768
    ),
  CONSTRAINT connector_tools_output_schema_check
    CHECK (
      output_schema IS NULL
      OR (
        jsonb_typeof(output_schema) = 'object'
        AND octet_length(output_schema::text) <= 32768
      )
    ),
  CONSTRAINT connector_tools_annotations_check
    CHECK (
      jsonb_typeof(annotations) = 'object'
      AND octet_length(annotations::text) <= 4096
    ),
  CONSTRAINT connector_tools_schema_hash_check
    CHECK (schema_hash ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE public.connector_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connector_tools FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.connector_tools FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.connector_tools TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.connector_tools_replace(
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
      SELECT 1
      FROM jsonb_array_elements(target_tools) AS item(value)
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
        OR (
          item.value->'title' <> 'null'::jsonb
          AND (
            jsonb_typeof(item.value->'title') <> 'string'
            OR char_length(item.value->>'title') NOT BETWEEN 1 AND 200
          )
        )
        OR jsonb_typeof(item.value->'input_schema') <> 'object'
        OR item.value->'input_schema'->>'type' <> 'object'
        OR octet_length((item.value->'input_schema')::text) > 32768
        OR (
          item.value->'output_schema' <> 'null'::jsonb
          AND (
            jsonb_typeof(item.value->'output_schema') <> 'object'
            OR octet_length((item.value->'output_schema')::text) > 32768
          )
        )
        OR jsonb_typeof(item.value->'annotations') <> 'object'
        OR octet_length((item.value->'annotations')::text) > 4096
        OR item.value->>'schema_hash' !~ '^[0-9a-f]{64}$'
    )
    OR (
      SELECT count(*) FROM jsonb_array_elements(target_tools)
    ) <> (
      SELECT count(DISTINCT item.value->>'name')
      FROM jsonb_array_elements(target_tools) AS item(value)
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector tool synchronization input is invalid.';
  END IF;

  PERFORM 1
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND installation.auth_type = 'oauth'
    AND installation.status IN ('active', 'degraded')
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
  SET title = EXCLUDED.title,
    description = EXCLUDED.description,
    input_schema = EXCLUDED.input_schema,
    output_schema = EXCLUDED.output_schema,
    annotations = EXCLUDED.annotations,
    schema_hash = EXCLUDED.schema_hash,
    enabled = true,
    discovered_at = EXCLUDED.discovered_at,
    updated_at = pg_catalog.clock_timestamp();

  UPDATE public.connector_installations AS installation
  SET last_tool_sync_at = target_discovered_at,
    revision = revision + 1,
    updated_at = pg_catalog.clock_timestamp()
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  RETURN QUERY
  SELECT tool.* FROM public.connector_tools AS tool
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND tool.enabled = true
  ORDER BY tool.name;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_tool_list(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_installation_id uuid
)
RETURNS SETOF public.connector_tools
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
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector tool access is not permitted.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = target_installation_id
      AND installation.status <> 'revoked'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connector installation was not found.';
  END IF;

  RETURN QUERY
  SELECT tool.* FROM public.connector_tools AS tool
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND tool.enabled = true
  ORDER BY tool.name;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.connector_tool_authorize(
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
  SELECT tool.*
  FROM public.connector_tools AS tool
  JOIN public.connector_installations AS installation
    ON installation.workspace_id = tool.workspace_id
    AND installation.id = tool.installation_id
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id
    AND tool.name = target_tool_name
    AND tool.schema_hash = target_schema_hash
    AND tool.enabled = true
    AND installation.auth_type = 'oauth'
    AND installation.status IN ('active', 'degraded')
    AND installation.last_tool_sync_at IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0007', MESSAGE = 'Connector tool is not allowlisted.';
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_tools_replace(
  uuid, uuid, uuid, uuid, jsonb, timestamptz
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_tool_list(
  uuid, uuid, uuid
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connector_tool_authorize(
  uuid, uuid, uuid, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_tools_replace(
  uuid, uuid, uuid, uuid, jsonb, timestamptz
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_tool_list(
  uuid, uuid, uuid
) TO service_role;
GRANT EXECUTE ON FUNCTION public.connector_tool_authorize(
  uuid, uuid, uuid, uuid, text, text
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
