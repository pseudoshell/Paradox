CREATE TABLE "chat_sandboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by_actor_id" uuid NOT NULL,
	"machine_id" text NOT NULL,
	"template" text DEFAULT 'agent-browser' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_sandboxes_chat_id_unique" UNIQUE("chat_id"),
	CONSTRAINT "chat_sandboxes_status_check" CHECK ("chat_sandboxes"."status" in ('active', 'deleted')),
	CONSTRAINT "chat_sandboxes_machine_id_length_check" CHECK (char_length("chat_sandboxes"."machine_id") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "chat_sandboxes" ADD CONSTRAINT "chat_sandboxes_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sandboxes" ADD CONSTRAINT "chat_sandboxes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_sandboxes_workspace_status_idx" ON "chat_sandboxes" USING btree ("workspace_id","status");
--> statement-breakpoint
ALTER TABLE "public"."chat_sandboxes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."chat_sandboxes" FROM "anon";--> statement-breakpoint
REVOKE ALL ON TABLE "public"."chat_sandboxes" FROM "authenticated";--> statement-breakpoint
GRANT ALL ON TABLE "public"."chat_sandboxes" TO "service_role";--> statement-breakpoint
GRANT SELECT ON TABLE "public"."chat_sandboxes" TO "authenticated";--> statement-breakpoint
CREATE POLICY "chat_sandboxes_select_member" ON "public"."chat_sandboxes" FOR SELECT USING (private.is_workspace_member("workspace_id"));
