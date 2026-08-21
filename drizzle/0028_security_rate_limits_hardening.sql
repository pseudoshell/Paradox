ALTER TABLE "public"."rate_limit_counters"
  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."rate_limit_counters"
  FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."security_audit_logs"
  FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE
  "public"."rate_limit_counters",
  "public"."security_audit_logs"
FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "public"."rate_limit_counters",
  "public"."security_audit_logs"
TO service_role;
--> statement-breakpoint
DROP POLICY IF EXISTS "Members can view security audit logs in their workspace"
  ON "public"."security_audit_logs";
--> statement-breakpoint
ALTER TABLE "public"."rate_limit_counters"
  ADD CONSTRAINT "rate_limit_counters_workspace_fk"
  FOREIGN KEY ("workspace_id")
  REFERENCES "public"."workspaces"("id")
  ON DELETE CASCADE;
ALTER TABLE "public"."rate_limit_counters"
  ADD CONSTRAINT "rate_limit_counters_bucket_key_check"
  CHECK (char_length("bucket_key") BETWEEN 3 AND 240);
ALTER TABLE "public"."rate_limit_counters"
  ADD CONSTRAINT "rate_limit_counters_hit_count_check"
  CHECK ("hit_count" > 0);
--> statement-breakpoint
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_workspace_fk"
  FOREIGN KEY ("workspace_id")
  REFERENCES "public"."workspaces"("id")
  ON DELETE CASCADE;
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_actor_membership_fk"
  FOREIGN KEY ("workspace_id", "actor_id")
  REFERENCES "public"."memberships"("workspace_id", "actor_id")
  ON DELETE SET NULL ("actor_id");
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_target_resource_check"
  CHECK ("target_resource" IS NULL OR char_length("target_resource") <= 500);
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_ip_address_check"
  CHECK ("ip_address" IS NULL OR char_length("ip_address") <= 64);
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_user_agent_check"
  CHECK ("user_agent" IS NULL OR char_length("user_agent") <= 512);
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_metadata_object_check"
  CHECK (jsonb_typeof("metadata") = 'object');
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_metadata_size_check"
  CHECK (octet_length(("metadata")::text) <= 32768);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  target_bucket_key text,
  target_workspace_id uuid,
  target_window_start timestamptz,
  target_max_hits integer
)
RETURNS TABLE (
  allowed boolean,
  current_hits integer
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  new_hit_count integer;
BEGIN
  IF target_workspace_id IS NULL
    OR target_window_start IS NULL
    OR target_bucket_key IS NULL
    OR char_length(target_bucket_key) NOT BETWEEN 3 AND 240
    OR target_max_hits NOT BETWEEN 1 AND 100000
  THEN
    RAISE EXCEPTION 'invalid rate limit request' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.rate_limit_counters (
    bucket_key, workspace_id, window_start, hit_count, updated_at
  )
  VALUES (
    target_bucket_key, target_workspace_id, target_window_start, 1, now()
  )
  ON CONFLICT (bucket_key, workspace_id, window_start)
  DO UPDATE SET
    hit_count = public.rate_limit_counters.hit_count + 1,
    updated_at = now()
  RETURNING public.rate_limit_counters.hit_count INTO new_hit_count;

  RETURN QUERY
  SELECT new_hit_count <= target_max_hits, new_hit_count;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(
  text, uuid, timestamptz, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(
  text, uuid, timestamptz, integer
) TO service_role;
