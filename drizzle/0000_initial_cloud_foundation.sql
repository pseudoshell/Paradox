CREATE TABLE "actors" (
	"id" uuid PRIMARY KEY NOT NULL,
	"auth_user_id" uuid NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actors_auth_user_id_unique" UNIQUE("auth_user_id"),
	CONSTRAINT "actors_id_auth_user_id_unique" UNIQUE("id","auth_user_id"),
	CONSTRAINT "actors_id_uuid_v7_check" CHECK (substring("actors"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
ALTER TABLE "actors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "artifact_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"created_by_actor_id" uuid NOT NULL,
	"source_run_id" uuid,
	"version" integer NOT NULL,
	"content_format" text DEFAULT 'markdown' NOT NULL,
	"content" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_versions_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "artifact_versions_workspace_artifact_version_unique" UNIQUE("workspace_id","artifact_id","version"),
	CONSTRAINT "artifact_versions_id_uuid_v7_check" CHECK (substring("artifact_versions"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "artifact_versions_version_check" CHECK ("artifact_versions"."version" > 0),
	CONSTRAINT "artifact_versions_metadata_object_check" CHECK (jsonb_typeof("artifact_versions"."metadata") = 'object')
);
--> statement-breakpoint
ALTER TABLE "artifact_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "artifacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"owner_actor_id" uuid NOT NULL,
	"source_message_id" uuid,
	"source_run_id" uuid,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'streaming' NOT NULL,
	"current_version" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifacts_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "artifacts_workspace_chat_id_id_unique" UNIQUE("workspace_id","chat_id","id"),
	CONSTRAINT "artifacts_id_uuid_v7_check" CHECK (substring("artifacts"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "artifacts_status_check" CHECK ("artifacts"."status" in ('streaming', 'complete', 'failed', 'cancelled')),
	CONSTRAINT "artifacts_title_length_check" CHECK (char_length("artifacts"."title") between 1 and 300),
	CONSTRAINT "artifacts_metadata_object_check" CHECK (jsonb_typeof("artifacts"."metadata") = 'object')
);
--> statement-breakpoint
ALTER TABLE "artifacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chats" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by_actor_id" uuid NOT NULL,
	"parent_chat_id" uuid,
	"branch_at_position" bigint,
	"title" text DEFAULT 'New Chat' NOT NULL,
	"model_id" text NOT NULL,
	"mode" text DEFAULT 'chat' NOT NULL,
	"archived_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chats_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "chats_id_uuid_v7_check" CHECK (substring("chats"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "chats_mode_check" CHECK ("chats"."mode" in ('chat', 'search', 'research')),
	CONSTRAINT "chats_branch_check" CHECK (("chats"."parent_chat_id" is null and "chats"."branch_at_position" is null) or ("chats"."parent_chat_id" is not null and "chats"."branch_at_position" is not null and "chats"."branch_at_position" >= 0)),
	CONSTRAINT "chats_title_length_check" CHECK (char_length("chats"."title") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "generation_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"initiated_by_actor_id" uuid NOT NULL,
	"request_message_id" uuid,
	"output_message_id" uuid,
	"operation_type" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"provider" text,
	"model_id" text,
	"workflow_execution_id" text,
	"attempt" integer DEFAULT 0 NOT NULL,
	"next_event_sequence" bigint DEFAULT 0 NOT NULL,
	"checkpoint" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"usage" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"error_message" text,
	"cancellation_requested_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"terminal_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generation_runs_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "generation_runs_workspace_chat_id_id_unique" UNIQUE("workspace_id","chat_id","id"),
	CONSTRAINT "generation_runs_idempotency_unique" UNIQUE("workspace_id","initiated_by_actor_id","operation_type","idempotency_key"),
	CONSTRAINT "generation_runs_id_uuid_v7_check" CHECK (substring("generation_runs"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "generation_runs_operation_type_check" CHECK ("generation_runs"."operation_type" in ('chat', 'research', 'artifact', 'connector')),
	CONSTRAINT "generation_runs_status_check" CHECK ("generation_runs"."status" in ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'expired')),
	CONSTRAINT "generation_runs_attempt_check" CHECK ("generation_runs"."attempt" >= 0),
	CONSTRAINT "generation_runs_next_event_sequence_check" CHECK ("generation_runs"."next_event_sequence" >= 0),
	CONSTRAINT "generation_runs_checkpoint_object_check" CHECK (jsonb_typeof("generation_runs"."checkpoint") = 'object'),
	CONSTRAINT "generation_runs_usage_object_check" CHECK (jsonb_typeof("generation_runs"."usage") = 'object')
);
--> statement-breakpoint
ALTER TABLE "generation_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "memberships" (
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_workspace_id_actor_id_pk" PRIMARY KEY("workspace_id","actor_id"),
	CONSTRAINT "memberships_role_check" CHECK ("memberships"."role" in ('owner', 'admin', 'member')),
	CONSTRAINT "memberships_status_check" CHECK ("memberships"."status" in ('active', 'suspended', 'revoked'))
);
--> statement-breakpoint
ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"author_actor_id" uuid,
	"position" bigint NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'accepted' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"attachment_descriptors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_descriptors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_code" text,
	"error_message" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "messages_workspace_chat_id_id_unique" UNIQUE("workspace_id","chat_id","id"),
	CONSTRAINT "messages_workspace_chat_position_unique" UNIQUE("workspace_id","chat_id","position"),
	CONSTRAINT "messages_id_uuid_v7_check" CHECK (substring("messages"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "messages_position_check" CHECK ("messages"."position" >= 0),
	CONSTRAINT "messages_role_check" CHECK ("messages"."role" in ('user', 'assistant', 'system', 'tool')),
	CONSTRAINT "messages_status_check" CHECK ("messages"."status" in ('accepted', 'streaming', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "messages_attachment_descriptors_array_check" CHECK (jsonb_typeof("messages"."attachment_descriptors") = 'array'),
	CONSTRAINT "messages_source_descriptors_array_check" CHECK (jsonb_typeof("messages"."source_descriptors") = 'array')
);
--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "run_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"type" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"producer" text NOT NULL,
	"producer_event_id" text,
	"attempt" integer DEFAULT 1 NOT NULL,
	"trace_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "run_events_workspace_run_sequence_unique" UNIQUE("workspace_id","run_id","sequence"),
	CONSTRAINT "run_events_id_uuid_v7_check" CHECK (substring("run_events"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "run_events_sequence_check" CHECK ("run_events"."sequence" > 0),
	CONSTRAINT "run_events_schema_version_check" CHECK ("run_events"."schema_version" > 0),
	CONSTRAINT "run_events_attempt_check" CHECK ("run_events"."attempt" > 0),
	CONSTRAINT "run_events_type_length_check" CHECK (char_length("run_events"."type") between 3 and 120),
	CONSTRAINT "run_events_producer_length_check" CHECK (char_length("run_events"."producer") between 1 and 120),
	CONSTRAINT "run_events_payload_object_check" CHECK (jsonb_typeof("run_events"."payload") = 'object'),
	CONSTRAINT "run_events_payload_size_check" CHECK (octet_length(("run_events"."payload")::text) <= 32768)
);
--> statement-breakpoint
ALTER TABLE "run_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_actor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_id_owner_actor_id_unique" UNIQUE("id","owner_actor_id"),
	CONSTRAINT "workspaces_id_uuid_v7_check" CHECK (substring("workspaces"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "workspaces_name_length_check" CHECK (char_length("workspaces"."name") between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD CONSTRAINT "artifact_versions_workspace_artifact_fk" FOREIGN KEY ("workspace_id","artifact_id") REFERENCES "public"."artifacts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD CONSTRAINT "artifact_versions_workspace_creator_membership_fk" FOREIGN KEY ("workspace_id","created_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_workspace_owner_membership_fk" FOREIGN KEY ("workspace_id","owner_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_workspace_creator_membership_fk" FOREIGN KEY ("workspace_id","created_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_workspace_parent_chat_fk" FOREIGN KEY ("workspace_id","parent_chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_runs" ADD CONSTRAINT "generation_runs_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_runs" ADD CONSTRAINT "generation_runs_workspace_initiator_membership_fk" FOREIGN KEY ("workspace_id","initiated_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_author_membership_fk" FOREIGN KEY ("workspace_id","author_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_events" ADD CONSTRAINT "run_events_workspace_run_fk" FOREIGN KEY ("workspace_id","run_id") REFERENCES "public"."generation_runs"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_actor_id_actors_id_fk" FOREIGN KEY ("owner_actor_id") REFERENCES "public"."actors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifact_versions_workspace_artifact_created_idx" ON "artifact_versions" USING btree ("workspace_id","artifact_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "artifacts_workspace_chat_updated_idx" ON "artifacts" USING btree ("workspace_id","chat_id","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "chats_workspace_updated_cursor_idx" ON "chats" USING btree ("workspace_id","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "generation_runs_workspace_status_updated_idx" ON "generation_runs" USING btree ("workspace_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "generation_runs_workspace_chat_created_idx" ON "generation_runs" USING btree ("workspace_id","chat_id","created_at");--> statement-breakpoint
CREATE INDEX "memberships_actor_status_workspace_idx" ON "memberships" USING btree ("actor_id","status","workspace_id");--> statement-breakpoint
CREATE INDEX "messages_workspace_chat_position_idx" ON "messages" USING btree ("workspace_id","chat_id","position");--> statement-breakpoint
CREATE INDEX "run_events_workspace_run_replay_idx" ON "run_events" USING btree ("workspace_id","run_id","sequence");--> statement-breakpoint
CREATE INDEX "run_events_workspace_occurred_idx" ON "run_events" USING btree ("workspace_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "run_events_producer_event_id_idx" ON "run_events" USING btree ("workspace_id","run_id","producer","producer_event_id") WHERE "run_events"."producer_event_id" is not null;--> statement-breakpoint
CREATE INDEX "workspaces_owner_actor_id_idx" ON "workspaces" USING btree ("owner_actor_id","created_at");
--> statement-breakpoint
ALTER TABLE "actors" ADD CONSTRAINT "actors_auth_user_fk"
	FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id")
	ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "generation_runs" ADD CONSTRAINT "generation_runs_workspace_request_message_fk"
	FOREIGN KEY ("workspace_id","chat_id","request_message_id")
	REFERENCES "public"."messages"("workspace_id","chat_id","id")
	ON DELETE SET NULL ("request_message_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "generation_runs" ADD CONSTRAINT "generation_runs_workspace_output_message_fk"
	FOREIGN KEY ("workspace_id","chat_id","output_message_id")
	REFERENCES "public"."messages"("workspace_id","chat_id","id")
	ON DELETE SET NULL ("output_message_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_workspace_source_message_fk"
	FOREIGN KEY ("workspace_id","chat_id","source_message_id")
	REFERENCES "public"."messages"("workspace_id","chat_id","id")
	ON DELETE SET NULL ("source_message_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_workspace_source_run_fk"
	FOREIGN KEY ("workspace_id","chat_id","source_run_id")
	REFERENCES "public"."generation_runs"("workspace_id","chat_id","id")
	ON DELETE SET NULL ("source_run_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "artifact_versions" ADD CONSTRAINT "artifact_versions_workspace_source_run_fk"
	FOREIGN KEY ("workspace_id","source_run_id")
	REFERENCES "public"."generation_runs"("workspace_id","id")
	ON DELETE SET NULL ("source_run_id") ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_current_version_fk"
	FOREIGN KEY ("workspace_id","id","current_version")
	REFERENCES "public"."artifact_versions"("workspace_id","artifact_id","version")
	ON DELETE no action ON UPDATE no action
	DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS "private";
--> statement-breakpoint
REVOKE ALL ON SCHEMA "private" FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION "private"."is_workspace_member"("target_workspace_id" uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
	SELECT (SELECT auth.uid()) IS NOT NULL
		AND EXISTS (
			SELECT 1
			FROM public.memberships AS membership
			INNER JOIN public.actors AS actor
				ON actor.id = membership.actor_id
			WHERE membership.workspace_id = target_workspace_id
				AND membership.status = 'active'
				AND actor.auth_user_id = (SELECT auth.uid())
		);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "private"."is_workspace_member"(uuid) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT USAGE ON SCHEMA "private" TO authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "private"."is_workspace_member"(uuid) TO authenticated, service_role;
--> statement-breakpoint
ALTER TABLE "actors" FORCE ROW LEVEL SECURITY;
ALTER TABLE "workspaces" FORCE ROW LEVEL SECURITY;
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;
ALTER TABLE "chats" FORCE ROW LEVEL SECURITY;
ALTER TABLE "messages" FORCE ROW LEVEL SECURITY;
ALTER TABLE "generation_runs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "artifacts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "artifact_versions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "run_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE
	"actors",
	"workspaces",
	"memberships",
	"chats",
	"messages",
	"generation_runs",
	"artifacts",
	"artifact_versions",
	"run_events"
FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON TABLE
	"actors",
	"workspaces",
	"memberships",
	"chats",
	"messages",
	"generation_runs",
	"artifacts",
	"artifact_versions",
	"run_events"
TO authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
	"actors",
	"workspaces",
	"memberships",
	"chats",
	"messages",
	"generation_runs",
	"artifacts",
	"artifact_versions",
	"run_events"
TO service_role;
--> statement-breakpoint
CREATE POLICY "actors_select_own"
	ON "actors"
	FOR SELECT
	TO authenticated
	USING (
		(SELECT auth.uid()) IS NOT NULL
		AND "auth_user_id" = (SELECT auth.uid())
	);
--> statement-breakpoint
CREATE POLICY "workspaces_select_member"
	ON "workspaces"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("id")));
--> statement-breakpoint
CREATE POLICY "memberships_select_member"
	ON "memberships"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "chats_select_member"
	ON "chats"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "messages_select_member"
	ON "messages"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "generation_runs_select_member"
	ON "generation_runs"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "artifacts_select_member"
	ON "artifacts"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "artifact_versions_select_member"
	ON "artifact_versions"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
--> statement-breakpoint
CREATE POLICY "run_events_select_member"
	ON "run_events"
	FOR SELECT
	TO authenticated
	USING ((SELECT private.is_workspace_member("workspace_id")));
