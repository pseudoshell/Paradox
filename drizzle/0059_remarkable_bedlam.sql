CREATE TABLE "turn_checkpoints" (
	"chat_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"stream_id" text NOT NULL,
	"model_id" text,
	"content" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "turn_checkpoints_content_size_check" CHECK (octet_length("turn_checkpoints"."content") <= 4194304),
	CONSTRAINT "turn_checkpoints_stream_id_length_check" CHECK (char_length("turn_checkpoints"."stream_id") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "turn_checkpoints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "turn_checkpoints" ADD CONSTRAINT "turn_checkpoints_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_checkpoints" ADD CONSTRAINT "turn_checkpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "turn_checkpoints_updated_at_idx" ON "turn_checkpoints" USING btree ("updated_at");