UPDATE public.connector_catalog
SET auth_type = 'none',
  default_scopes = '[]'::jsonb,
  config_version = 2,
  updated_at = pg_catalog.clock_timestamp()
WHERE id IN ('parallel', 'godaddy', 'cryptocom');
--> statement-breakpoint
UPDATE public.connector_installations
SET status = 'revoked',
  failure_code = NULL,
  failure_summary = NULL,
  revoked_at = pg_catalog.clock_timestamp(),
  revision = revision + 1,
  updated_at = pg_catalog.clock_timestamp()
WHERE status = 'pending'
  AND credential_id IS NULL
  AND last_tool_sync_at IS NULL;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
