ALTER TABLE "workspaces" ADD COLUMN "kind" text DEFAULT 'personal' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_owner_personal_unique" ON "workspaces" USING btree ("owner_actor_id") WHERE "workspaces"."kind" = 'personal';--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_kind_check" CHECK ("workspaces"."kind" in ('personal', 'organization'));--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."bootstrap_personal_workspace"(
  "target_auth_user_id" uuid,
  "proposed_actor_id" uuid,
  "proposed_workspace_id" uuid
)
RETURNS TABLE (
  "actor_id" uuid,
  "workspace_id" uuid,
  "membership_role" text,
  "membership_status" text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  resolved_actor_id uuid;
  resolved_workspace_id uuid;
BEGIN
  INSERT INTO public.actors (id, auth_user_id)
  VALUES (proposed_actor_id, target_auth_user_id)
  ON CONFLICT (auth_user_id) DO NOTHING;

  SELECT actors.id
    INTO STRICT resolved_actor_id
    FROM public.actors AS actors
   WHERE actors.auth_user_id = target_auth_user_id;

  INSERT INTO public.workspaces (id, owner_actor_id, kind, name)
  VALUES (
    proposed_workspace_id,
    resolved_actor_id,
    'personal',
    'Personal workspace'
  )
  ON CONFLICT (owner_actor_id) WHERE kind = 'personal' DO NOTHING;

  SELECT workspaces.id
    INTO STRICT resolved_workspace_id
    FROM public.workspaces AS workspaces
   WHERE workspaces.owner_actor_id = resolved_actor_id
     AND workspaces.kind = 'personal';

  INSERT INTO public.memberships (workspace_id, actor_id, role, status)
  VALUES (resolved_workspace_id, resolved_actor_id, 'owner', 'active')
  ON CONFLICT (workspace_id, actor_id) DO NOTHING;

  RETURN QUERY
  SELECT
    memberships.actor_id,
    memberships.workspace_id,
    memberships.role,
    memberships.status
  FROM public.memberships AS memberships
  WHERE memberships.workspace_id = resolved_workspace_id
    AND memberships.actor_id = resolved_actor_id;
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."bootstrap_personal_workspace"(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."bootstrap_personal_workspace"(uuid, uuid, uuid)
  TO service_role;
