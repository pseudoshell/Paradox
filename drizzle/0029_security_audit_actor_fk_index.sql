CREATE INDEX "security_audit_logs_workspace_actor_idx"
  ON "public"."security_audit_logs" ("workspace_id", "actor_id")
  WHERE "actor_id" IS NOT NULL;
