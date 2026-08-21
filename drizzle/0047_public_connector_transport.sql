UPDATE public.connector_catalog
SET auth_type = 'none',
  default_scopes = '[]'::jsonb,
  config_version = 2,
  updated_at = pg_catalog.clock_timestamp()
WHERE id = 'yahoofinance';
--> statement-breakpoint
UPDATE public.connector_installations
SET auth_type = 'none',
  status = 'pending',
  catalog_config_version = 2,
  failure_code = NULL,
  failure_summary = NULL,
  revision = revision + 1,
  updated_at = pg_catalog.clock_timestamp()
WHERE catalog_id = 'yahoofinance'
  AND status <> 'revoked'
  AND credential_id IS NULL;
--> statement-breakpoint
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
    AND (
      (installation.auth_type = 'oauth' AND installation.status IN ('active', 'degraded'))
      OR (installation.auth_type = 'none' AND installation.status IN ('pending', 'active', 'degraded'))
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
    status = CASE WHEN installation.auth_type = 'none' THEN 'active' ELSE installation.status END,
    failure_code = CASE WHEN installation.auth_type = 'none' THEN NULL ELSE installation.failure_code END,
    failure_summary = CASE WHEN installation.auth_type = 'none' THEN NULL ELSE installation.failure_summary END,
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
REVOKE ALL ON FUNCTION public.connector_tools_replace(uuid, uuid, uuid, uuid, jsonb, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_tools_replace(uuid, uuid, uuid, uuid, jsonb, timestamptz)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
