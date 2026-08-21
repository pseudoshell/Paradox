CREATE INDEX "connector_oauth_transactions_session_idx"
  ON "private"."connector_oauth_transactions" ("session_id");
CREATE INDEX "connector_oauth_transactions_workspace_actor_idx"
  ON "private"."connector_oauth_transactions" ("workspace_id", "actor_id");
CREATE INDEX "connector_oauth_transactions_workspace_installation_idx"
  ON "private"."connector_oauth_transactions" ("workspace_id", "installation_id");
