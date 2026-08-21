CREATE FUNCTION public.connector_disconnect(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_installation_id uuid,
  proposed_credential_audit_ids uuid[]
)
RETURNS SETOF public.connector_installations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  actor_role text;
  disconnected_at timestamptz;
  target_installation public.connector_installations%ROWTYPE;
BEGIN
  IF target_workspace_id IS NULL OR target_actor_id IS NULL
    OR target_installation_id IS NULL
    OR cardinality(proposed_credential_audit_ids) <> 4
    OR EXISTS (
      SELECT 1 FROM unnest(proposed_credential_audit_ids) AS audit_id(value)
      WHERE audit_id.value IS NULL
        OR substring(audit_id.value::text from 15 for 1) <> '7'
    )
    OR (
      SELECT count(DISTINCT audit_id.value)
      FROM unnest(proposed_credential_audit_ids) AS audit_id(value)
    ) <> 4
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Connector disconnect input is invalid.';
  END IF;

  SELECT membership.role INTO actor_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';
  IF NOT FOUND OR actor_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connector disconnect is not permitted.';
  END IF;

  SELECT installation.* INTO target_installation
  FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The connector was not found.';
  END IF;
  IF target_installation.status = 'revoked' THEN
    RETURN QUERY
    SELECT installation.* FROM public.connector_installations AS installation
    WHERE installation.workspace_id = target_workspace_id
      AND installation.id = target_installation_id;
    RETURN;
  END IF;

  disconnected_at := pg_catalog.clock_timestamp();

  UPDATE private.connector_oauth_transactions AS transaction
  SET consumed_at = COALESCE(transaction.consumed_at, disconnected_at),
    failed_at = disconnected_at,
    failure_code = 'CONNECTOR_DISCONNECTED'
  WHERE transaction.workspace_id = target_workspace_id
    AND transaction.installation_id = target_installation_id
    AND transaction.completed_at IS NULL
    AND transaction.failed_at IS NULL;

  UPDATE private.connector_oauth_bindings AS binding
  SET refresh_lease_token = NULL,
    refresh_lease_expires_at = NULL,
    refresh_failure_code = 'CONNECTOR_DISCONNECTED',
    revision = binding.revision + 1,
    updated_at = disconnected_at
  WHERE binding.workspace_id = target_workspace_id
    AND binding.installation_id = target_installation_id;

  WITH candidate_credentials AS (
    SELECT DISTINCT credential.id
    FROM private.credentials AS credential
    WHERE credential.workspace_id = target_workspace_id
      AND credential.status = 'active'
      AND credential.id IN (
        target_installation.credential_id,
        (
          SELECT binding.access_credential_id
          FROM private.connector_oauth_bindings AS binding
          WHERE binding.workspace_id = target_workspace_id
            AND binding.installation_id = target_installation_id
        ),
        (
          SELECT binding.refresh_credential_id
          FROM private.connector_oauth_bindings AS binding
          WHERE binding.workspace_id = target_workspace_id
            AND binding.installation_id = target_installation_id
        ),
        (
          SELECT binding.client_credential_id
          FROM private.connector_oauth_bindings AS binding
          WHERE binding.workspace_id = target_workspace_id
            AND binding.installation_id = target_installation_id
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.connector_installations AS other_installation
        WHERE other_installation.workspace_id = target_workspace_id
          AND other_installation.id <> target_installation_id
          AND other_installation.status <> 'revoked'
          AND other_installation.credential_id = credential.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM private.connector_oauth_bindings AS other_binding
        JOIN public.connector_installations AS other_installation
          ON other_installation.workspace_id = other_binding.workspace_id
          AND other_installation.id = other_binding.installation_id
        WHERE other_binding.workspace_id = target_workspace_id
          AND other_binding.installation_id <> target_installation_id
          AND other_installation.status <> 'revoked'
          AND credential.id IN (
            other_binding.access_credential_id,
            other_binding.refresh_credential_id,
            other_binding.client_credential_id
          )
      )
  ), revoked_credentials AS (
    UPDATE private.credentials AS credential
    SET status = 'revoked', revoked_at = disconnected_at,
      updated_at = disconnected_at
    FROM candidate_credentials AS candidate
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = candidate.id
    RETURNING credential.id, credential.purpose
  ), numbered_credentials AS (
    SELECT revoked.id, revoked.purpose,
      row_number() OVER (ORDER BY revoked.id) AS position
    FROM revoked_credentials AS revoked
  )
  INSERT INTO private.credential_audit_events (
    id, workspace_id, credential_id, actor_id, purpose, action, outcome,
    metadata, occurred_at
  )
  SELECT proposed_credential_audit_ids[numbered.position::integer],
    target_workspace_id, numbered.id, target_actor_id, numbered.purpose,
    'revoked', 'succeeded',
    jsonb_build_object('reason', 'connector-disconnect',
      'installation_id', target_installation_id),
    disconnected_at
  FROM numbered_credentials AS numbered;

  DELETE FROM public.connector_tools AS tool
  WHERE tool.workspace_id = target_workspace_id
    AND tool.installation_id = target_installation_id;

  UPDATE public.connector_installations AS installation
  SET credential_id = NULL,
    status = 'revoked',
    failure_code = NULL,
    failure_summary = NULL,
    revoked_at = disconnected_at,
    revision = installation.revision + 1,
    updated_at = disconnected_at
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;

  RETURN QUERY
  SELECT installation.* FROM public.connector_installations AS installation
  WHERE installation.workspace_id = target_workspace_id
    AND installation.id = target_installation_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.connector_disconnect(uuid, uuid, uuid, uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.connector_disconnect(uuid, uuid, uuid, uuid[])
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
