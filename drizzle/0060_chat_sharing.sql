-- Chat publishing: a public, revocable link to a frozen snapshot of a chat,
-- plus the fork that lets a signed-in reader continue that chat in their own
-- workspace.
--
-- The public state belongs to the chat (chats.published_at), not to the share
-- row, so unpublishing is a property of the chat itself and a stale token can
-- never keep serving content. Exactly one unrevoked share may exist per chat;
-- the partial unique index is what makes "publish" idempotent under a race.
--
-- The snapshot is the source of truth for the public page. message_ids records
-- which rows were captured so a fork copies exactly what the reader saw, not
-- whatever the chat has grown into since.

CREATE TABLE "chat_forks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"fork_workspace_id" uuid NOT NULL,
	"fork_chat_id" uuid NOT NULL,
	"forked_by_actor_id" uuid NOT NULL,
	"source_share_id" uuid,
	"source_chat_id" uuid NOT NULL,
	"source_workspace_id" uuid NOT NULL,
	"forked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_forks_workspace_chat_unique" UNIQUE("fork_workspace_id","fork_chat_id"),
	CONSTRAINT "chat_forks_one_per_reader_unique" UNIQUE("fork_workspace_id","forked_by_actor_id","source_share_id"),
	CONSTRAINT "chat_forks_id_uuid_v7_check" CHECK (substring("chat_forks"."id"::text from 15 for 1) = '7')
);
--> statement-breakpoint
ALTER TABLE "chat_forks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chat_shares" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"created_by_actor_id" uuid NOT NULL,
	"token" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"snapshot_version" integer DEFAULT 1 NOT NULL,
	"message_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"message_count" integer NOT NULL,
	"view_count" bigint DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"snapshot_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_viewed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "chat_shares_id_uuid_v7_check" CHECK (substring("chat_shares"."id"::text from 15 for 1) = '7'),
	CONSTRAINT "chat_shares_token_format_check" CHECK ("chat_shares"."token" ~ '^[A-Za-z0-9_-]{22,128}$'),
	CONSTRAINT "chat_shares_snapshot_object_check" CHECK (jsonb_typeof("chat_shares"."snapshot") = 'object'),
	CONSTRAINT "chat_shares_snapshot_version_check" CHECK ("chat_shares"."snapshot_version" >= 1),
	CONSTRAINT "chat_shares_message_count_check" CHECK ("chat_shares"."message_count" >= 0),
	CONSTRAINT "chat_shares_view_count_check" CHECK ("chat_shares"."view_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "chat_shares" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_forks" ADD CONSTRAINT "chat_forks_fork_chat_fk" FOREIGN KEY ("fork_workspace_id","fork_chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_forks" ADD CONSTRAINT "chat_forks_fork_actor_membership_fk" FOREIGN KEY ("fork_workspace_id","forked_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_shares" ADD CONSTRAINT "chat_shares_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_shares" ADD CONSTRAINT "chat_shares_workspace_creator_membership_fk" FOREIGN KEY ("workspace_id","created_by_actor_id") REFERENCES "public"."memberships"("workspace_id","actor_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_forks_source_chat_idx" ON "chat_forks" USING btree ("source_chat_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_shares_token_unique_idx" ON "chat_shares" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_shares_live_per_chat_idx" ON "chat_shares" USING btree ("workspace_id","chat_id") WHERE "chat_shares"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "chat_shares_chat_published_idx" ON "chat_shares" USING btree ("chat_id","published_at" DESC NULLS LAST);

CREATE POLICY "chat_shares_select_member"
  ON "public"."chat_shares"
  FOR SELECT
  USING (private.is_workspace_member("workspace_id"));

CREATE POLICY "chat_forks_select_member"
  ON "public"."chat_forks"
  FOR SELECT
  USING (private.is_workspace_member("fork_workspace_id"));

-- Publishes a chat: stamps the chat, freezes the snapshot and mints the link in
-- one statement pair. Only the chat's creator may publish it, so a workspace
-- member can never expose somebody else's conversation.
CREATE OR REPLACE FUNCTION "public"."chat_publish"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "proposed_share_id" uuid,
  "target_token" text,
  "target_snapshot" jsonb,
  "target_message_ids" uuid[],
  "target_message_count" integer
)
RETURNS SETOF public.chat_shares
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  published_chat public.chats;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  SELECT chat.* INTO published_chat
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.deleted_at IS NULL
    AND chat.created_by_actor_id = target_actor_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  IF published_chat.published_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Chat is already published.';
  END IF;

  UPDATE public.chats AS chat
  SET published_at = now(), updated_at = now()
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id;

  RETURN QUERY
  WITH inserted AS (
    INSERT INTO public.chat_shares (
      id,
      workspace_id,
      chat_id,
      created_by_actor_id,
      token,
      snapshot,
      message_ids,
      message_count
    )
    VALUES (
      proposed_share_id,
      target_workspace_id,
      target_chat_id,
      target_actor_id,
      target_token,
      target_snapshot,
      target_message_ids,
      target_message_count
    )
    RETURNING *
  )
  SELECT * FROM inserted;
END;
$$;

-- Refreshes a published chat's snapshot in place. The token is deliberately
-- unchanged: an owner updating the link is asking for the same URL to show the
-- new exchanges.
CREATE OR REPLACE FUNCTION "public"."chat_share_refresh"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid,
  "target_snapshot" jsonb,
  "target_message_ids" uuid[],
  "target_message_count" integer
)
RETURNS SETOF public.chat_shares
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.chats AS chat
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id
      AND chat.deleted_at IS NULL
      AND chat.created_by_actor_id = target_actor_id
      AND chat.published_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  RETURN QUERY
  WITH updated AS (
    UPDATE public.chat_shares AS share
    SET snapshot = target_snapshot,
        snapshot_version = share.snapshot_version + 1,
        message_ids = target_message_ids,
        message_count = target_message_count,
        snapshot_updated_at = now()
    WHERE share.workspace_id = target_workspace_id
      AND share.chat_id = target_chat_id
      AND share.revoked_at IS NULL
    RETURNING *
  )
  SELECT * FROM updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Shared link was not found.';
  END IF;
END;
$$;

-- Unpublishes: the chat stops being public and every live token for it dies.
-- Already-forked copies are ordinary chats in their owner's workspace and are
-- untouched by design.
CREATE OR REPLACE FUNCTION "public"."chat_unpublish"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_chat_id" uuid
)
RETURNS SETOF public.chat_shares
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  UPDATE public.chats AS chat
  SET published_at = NULL, updated_at = now()
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
    AND chat.created_by_actor_id = target_actor_id;

  RETURN QUERY
  WITH revoked AS (
    UPDATE public.chat_shares AS share
    SET revoked_at = now()
    WHERE share.workspace_id = target_workspace_id
      AND share.chat_id = target_chat_id
      AND share.revoked_at IS NULL
    RETURNING *
  )
  SELECT * FROM revoked;
END;
$$;

-- The anonymous read. Returns the frozen snapshot only while the chat is still
-- published, and counts the view. A revoked token and an unknown token are the
-- same empty result on purpose: the page must not be an oracle for guessing.
CREATE OR REPLACE FUNCTION "public"."chat_share_read"("target_token" text)
RETURNS TABLE (
  "share_id" uuid,
  "chat_id" uuid,
  "workspace_id" uuid,
  "snapshot" jsonb,
  "snapshot_version" integer,
  "message_count" integer,
  "published_at" timestamp with time zone,
  "snapshot_updated_at" timestamp with time zone
)
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  WITH viewed AS (
    UPDATE public.chat_shares AS share
    SET view_count = share.view_count + 1,
        last_viewed_at = now()
    FROM public.chats AS chat
    WHERE share.token = target_token
      AND share.revoked_at IS NULL
      AND chat.workspace_id = share.workspace_id
      AND chat.id = share.chat_id
      AND chat.deleted_at IS NULL
      AND chat.published_at IS NOT NULL
    RETURNING
      share.id,
      share.chat_id,
      share.workspace_id,
      share.snapshot,
      share.snapshot_version,
      share.message_count,
      share.published_at,
      share.snapshot_updated_at
  )
  SELECT * FROM viewed;
END;
$$;

-- Forks a shared chat into the reader's workspace: a real copy of the messages
-- the snapshot captured, with fresh ids, authorship rewritten to the reader and
-- provenance recorded one way. Repeating the call returns the existing fork.
CREATE OR REPLACE FUNCTION "public"."chat_fork_from_share"(
  "target_token" text,
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "proposed_chat_id" uuid,
  "proposed_message_ids" uuid[],
  "target_model_id" text,
  "target_title" text
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  source_share public.chat_shares;
  source_chat public.chats;
  existing_chat public.chats;
  inserted_chat public.chats;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  SELECT share.* INTO source_share
  FROM public.chat_shares AS share
  JOIN public.chats AS chat
    ON chat.workspace_id = share.workspace_id
   AND chat.id = share.chat_id
  WHERE share.token = target_token
    AND share.revoked_at IS NULL
    AND chat.deleted_at IS NULL
    AND chat.published_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Shared chat was not found.';
  END IF;

  SELECT chat.* INTO source_chat
  FROM public.chats AS chat
  WHERE chat.workspace_id = source_share.workspace_id
    AND chat.id = source_share.chat_id;

  SELECT chat.* INTO existing_chat
  FROM public.chat_forks AS fork
  JOIN public.chats AS chat
    ON chat.workspace_id = fork.fork_workspace_id
   AND chat.id = fork.fork_chat_id
  WHERE fork.fork_workspace_id = target_workspace_id
    AND fork.forked_by_actor_id = target_actor_id
    AND fork.source_share_id = source_share.id
    AND chat.deleted_at IS NULL;

  IF FOUND THEN
    RETURN QUERY SELECT existing_chat.*;
    RETURN;
  END IF;

  INSERT INTO public.chats (
    id,
    workspace_id,
    created_by_actor_id,
    title,
    model_id,
    mode
  )
  VALUES (
    proposed_chat_id,
    target_workspace_id,
    target_actor_id,
    target_title,
    target_model_id,
    'chat'
  )
  RETURNING * INTO inserted_chat;

  INSERT INTO public.messages (
    id,
    workspace_id,
    chat_id,
    author_actor_id,
    position,
    role,
    status,
    content,
    attachment_descriptors,
    source_descriptors,
    model_id,
    completed_at,
    created_at,
    updated_at
  )
  SELECT
    proposed_message_ids[ordered.rank],
    target_workspace_id,
    proposed_chat_id,
    CASE WHEN ordered.role = 'user' THEN target_actor_id ELSE NULL END,
    ordered.position,
    ordered.role,
    'completed',
    ordered.content,
    '[]'::jsonb,
    ordered.source_descriptors,
    ordered.model_id,
    ordered.completed_at,
    ordered.created_at,
    now()
  FROM (
    SELECT
      message.*,
      row_number() OVER (ORDER BY message.position) AS rank
    FROM public.messages AS message
    WHERE message.workspace_id = source_share.workspace_id
      AND message.chat_id = source_share.chat_id
      AND message.id = ANY (source_share.message_ids)
  ) AS ordered
  WHERE proposed_message_ids[ordered.rank] IS NOT NULL;

  INSERT INTO public.chat_forks (
    id,
    fork_workspace_id,
    fork_chat_id,
    forked_by_actor_id,
    source_share_id,
    source_chat_id,
    source_workspace_id
  )
  VALUES (
    proposed_chat_id,
    target_workspace_id,
    proposed_chat_id,
    target_actor_id,
    source_share.id,
    source_share.chat_id,
    source_share.workspace_id
  )
  ON CONFLICT (fork_workspace_id, forked_by_actor_id, source_share_id) DO NOTHING;

  RETURN QUERY SELECT inserted_chat.*;
END;
$$;

REVOKE ALL ON FUNCTION "public"."chat_publish"(uuid, uuid, uuid, uuid, text, jsonb, uuid[], integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."chat_share_refresh"(uuid, uuid, uuid, jsonb, uuid[], integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."chat_unpublish"(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."chat_share_read"(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."chat_fork_from_share"(text, uuid, uuid, uuid, uuid[], text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."chat_publish"(uuid, uuid, uuid, uuid, text, jsonb, uuid[], integer) TO service_role;
GRANT EXECUTE ON FUNCTION "public"."chat_share_refresh"(uuid, uuid, uuid, jsonb, uuid[], integer) TO service_role;
GRANT EXECUTE ON FUNCTION "public"."chat_unpublish"(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION "public"."chat_share_read"(text) TO service_role;
GRANT EXECUTE ON FUNCTION "public"."chat_fork_from_share"(text, uuid, uuid, uuid, uuid[], text, text) TO service_role;
