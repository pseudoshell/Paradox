ALTER TABLE "public"."security_audit_logs"
  DROP CONSTRAINT "security_audit_logs_actor_membership_fk";
ALTER TABLE "public"."security_audit_logs"
  ADD CONSTRAINT "security_audit_logs_actor_membership_fk"
  FOREIGN KEY ("workspace_id", "actor_id")
  REFERENCES "public"."memberships"("workspace_id", "actor_id")
  ON DELETE RESTRICT;
