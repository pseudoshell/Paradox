CREATE TABLE "actor_appearance" (
	"actor_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"background_object_key" text,
	"background_mime_type" text,
	"background_byte_size" integer,
	"background_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actor_appearance_background_check" CHECK (("actor_appearance"."background_object_key" is null and "actor_appearance"."background_mime_type" is null and "actor_appearance"."background_byte_size" is null and "actor_appearance"."background_updated_at" is null) or ("actor_appearance"."background_object_key" is not null and "actor_appearance"."background_mime_type" is not null and "actor_appearance"."background_byte_size" is not null and "actor_appearance"."background_updated_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "actor_appearance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "actor_appearance" ADD CONSTRAINT "actor_appearance_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actor_appearance" ADD CONSTRAINT "actor_appearance_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;