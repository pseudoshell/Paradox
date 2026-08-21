CREATE INDEX "artifact_versions_workspace_creator_idx" ON "artifact_versions" USING btree ("workspace_id","created_by_actor_id");--> statement-breakpoint
CREATE INDEX "artifact_versions_workspace_source_run_idx" ON "artifact_versions" USING btree ("workspace_id","source_run_id");--> statement-breakpoint
CREATE INDEX "artifacts_workspace_owner_idx" ON "artifacts" USING btree ("workspace_id","owner_actor_id");--> statement-breakpoint
CREATE INDEX "artifacts_workspace_source_message_idx" ON "artifacts" USING btree ("workspace_id","chat_id","source_message_id");--> statement-breakpoint
CREATE INDEX "artifacts_workspace_source_run_idx" ON "artifacts" USING btree ("workspace_id","chat_id","source_run_id");--> statement-breakpoint
CREATE INDEX "artifacts_current_version_idx" ON "artifacts" USING btree ("workspace_id","id","current_version");--> statement-breakpoint
CREATE INDEX "chats_workspace_creator_idx" ON "chats" USING btree ("workspace_id","created_by_actor_id");--> statement-breakpoint
CREATE INDEX "chats_workspace_parent_idx" ON "chats" USING btree ("workspace_id","parent_chat_id");--> statement-breakpoint
CREATE INDEX "generation_runs_workspace_request_message_idx" ON "generation_runs" USING btree ("workspace_id","chat_id","request_message_id");--> statement-breakpoint
CREATE INDEX "generation_runs_workspace_output_message_idx" ON "generation_runs" USING btree ("workspace_id","chat_id","output_message_id");--> statement-breakpoint
CREATE INDEX "messages_workspace_author_idx" ON "messages" USING btree ("workspace_id","author_actor_id");
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM PUBLIC, anon, authenticated;
