CREATE INDEX "library_entries_workspace_file_idx"
  ON "library_entries" ("workspace_id", "file_id");
CREATE INDEX "library_entries_workspace_artifact_idx"
  ON "library_entries" ("workspace_id", "artifact_id");
