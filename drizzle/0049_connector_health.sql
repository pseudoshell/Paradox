CREATE FUNCTION public.connector_health_record(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_installation_id uuid,
  target_expected_revision integer,
  target_healthy boolean,
  target_checked_at timestamptz
)
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_expected_revision IS NULL OR target_expected_revision < 1
    OR target_healthy IS NULL OR target_checked_at IS NULL
    OR target_checked_at < pg_catalog.clock_timestamp() - interval '5 minutes'
    OR target_checked_at > pg_catalog.clock_timestamp() + interval '1 minute'
    OR NOT EXISTS (
      SELECT 1 FROM public.memberships AS membership
      WHERE membership.workspace_id = target_workspace_id
        AND membership.actor_id = target_actor_id
        AND membership.status = 'active'
    )
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector health update is not permitted.';
  END IF;

  UPDATE public.connector_installations AS installation
  SET status = CASE WHEN target_healthy THEN 'active' ELSE 'degraded' END,
    last_health_check_at = target_checked_at,
    failure_code = CASE WHEN target_healthy THEN NULL ELSE 'MCP_HEALTH_UNAVAILABLE' END,
    failure_summary = CASE WHEN target_healthy THEN NULL
      ELSE 'The connector did not respond to a bounded MCP health check.' END,
    revision = installation.revision + 1,
    updated_at = target_checked_at
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
    AND installation.revision = target_expected_revision
    AND installation.status IN ('active', 'degraded');

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connector health target is unavailable.';
  END IF;

  RETURN QUERY
  SELECT installation.* FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_health_record(
  uuid, uuid, uuid, integer, boolean, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_health_record(
  uuid, uuid, uuid, integer, boolean, timestamptz
) TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
