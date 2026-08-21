CREATE TABLE "public"."rate_limit_counters" (
  "bucket_key" text NOT NULL,
  "workspace_id" uuid NOT NULL,
  "window_start" timestamptz NOT NULL,
  "hit_count" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY ("bucket_key", "workspace_id", "window_start")
);
--> statement-breakpoint
CREATE INDEX "rate_limit_counters_workspace_window_idx"
  ON "public"."rate_limit_counters" ("workspace_id", "window_start");
--> statement-breakpoint
CREATE TABLE "public"."security_audit_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "actor_id" uuid,
  "event_type" text NOT NULL,
  "target_resource" text,
  "ip_address" text,
  "user_agent" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "security_audit_logs_event_type_check"
    CHECK (char_length("event_type") BETWEEN 3 AND 120)
);
--> statement-breakpoint
CREATE INDEX "security_audit_logs_workspace_created_idx"
  ON "public"."security_audit_logs" ("workspace_id", "created_at" DESC);
--> statement-breakpoint
ALTER TABLE "public"."security_audit_logs"
  ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "Members can view security audit logs in their workspace"
  ON "public"."security_audit_logs"
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM "public"."memberships" m
      WHERE m."workspace_id" = "security_audit_logs"."workspace_id"
        AND m."actor_id" = (
          SELECT a."id" FROM "public"."actors" a WHERE a."auth_user_id" = auth.uid() LIMIT 1
        )
        AND m."status" = 'active'
    )
  );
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
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_hit_count integer;
BEGIN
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
  SELECT (new_hit_count <= target_max_hits) AS allowed, new_hit_count AS current_hits;
END;
$$;
