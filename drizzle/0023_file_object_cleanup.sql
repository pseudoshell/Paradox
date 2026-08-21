CREATE TABLE public.file_object_cleanup_jobs (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE RESTRICT,
  file_id uuid,
  storage_bucket text NOT NULL,
  storage_object_key text NOT NULL,
  reason text NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  available_at timestamptz DEFAULT now() NOT NULL,
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error_code text,
  completed_at timestamptz,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT file_object_cleanup_jobs_pkey
    PRIMARY KEY (storage_bucket, storage_object_key),
  CONSTRAINT file_object_cleanup_jobs_workspace_file_unique
    UNIQUE (workspace_id, file_id),
  CONSTRAINT file_object_cleanup_jobs_workspace_file_fk
    FOREIGN KEY (workspace_id, file_id)
    REFERENCES public.file_objects(workspace_id, id)
    ON DELETE CASCADE,
  CONSTRAINT file_object_cleanup_jobs_bucket_check
    CHECK (storage_bucket = 'private-files'),
  CONSTRAINT file_object_cleanup_jobs_key_check
    CHECK (
      storage_object_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND split_part(storage_object_key, '/', 1) = workspace_id::text
      AND (
        file_id IS NULL
        OR split_part(storage_object_key, '/', 2) = file_id::text
      )
    ),
  CONSTRAINT file_object_cleanup_jobs_reason_check
    CHECK (reason IN (
      'explicit_delete', 'chat_delete', 'staging_expired',
      'validation_failed', 'orphaned_object'
    )),
  CONSTRAINT file_object_cleanup_jobs_status_check
    CHECK (status IN ('pending', 'processing', 'retry_wait', 'completed')),
  CONSTRAINT file_object_cleanup_jobs_attempts_check
    CHECK (attempts >= 0),
  CONSTRAINT file_object_cleanup_jobs_lease_check
    CHECK (
      (status = 'processing') =
      (lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    ),
  CONSTRAINT file_object_cleanup_jobs_completion_check
    CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CONSTRAINT file_object_cleanup_jobs_error_check
    CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,64}$')
);
--> statement-breakpoint
CREATE INDEX file_object_cleanup_jobs_claim_idx
  ON public.file_object_cleanup_jobs (available_at, updated_at)
  WHERE status IN ('pending', 'retry_wait');
CREATE INDEX file_object_cleanup_jobs_lease_idx
  ON public.file_object_cleanup_jobs (lease_expires_at)
  WHERE status = 'processing';
CREATE INDEX file_object_cleanup_jobs_workspace_status_idx
  ON public.file_object_cleanup_jobs (workspace_id, status, updated_at);
--> statement-breakpoint
ALTER TABLE public.file_object_cleanup_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_object_cleanup_jobs
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.file_object_cleanup_jobs
  TO service_role;
GRANT UPDATE (status, deleted_at, updated_at)
  ON TABLE public.file_objects TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.file_mark_deleted(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_file_id uuid
)
RETURNS SETOF public.file_objects
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_file public.file_objects%ROWTYPE;
  target_role text;
  deletion_timestamp timestamptz;
BEGIN
  SELECT membership.role INTO target_role
  FROM public.memberships AS membership
  WHERE membership.workspace_id = target_workspace_id
    AND membership.actor_id = target_actor_id
    AND membership.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File deletion is not permitted.';
  END IF;

  SELECT file.* INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;

  IF target_file.uploaded_by_actor_id <> target_actor_id
    AND target_role NOT IN ('owner', 'admin')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File deletion is not permitted.';
  END IF;

  deletion_timestamp := COALESCE(target_file.deleted_at, now());
  IF target_file.status <> 'deleted' THEN
    UPDATE public.file_objects AS file
    SET status = 'deleted',
        deleted_at = deletion_timestamp,
        updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id;
  END IF;

  INSERT INTO public.file_object_cleanup_jobs (
    workspace_id, file_id, storage_bucket, storage_object_key,
    reason, available_at
  ) VALUES (
    target_file.workspace_id, target_file.id, target_file.storage_bucket,
    target_file.storage_object_key, 'explicit_delete',
    GREATEST(target_file.expires_at, now())
  )
  ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;

  RETURN QUERY
  SELECT file.* FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_cleanup_reconcile(target_limit integer DEFAULT 100)
RETURNS TABLE (expired_count integer, queued_count integer, orphan_count integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_limit < 1 OR target_limit > 500 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Cleanup reconciliation limit is invalid.';
  END IF;

  WITH candidates AS (
    SELECT file.workspace_id, file.id
    FROM public.file_objects AS file
    WHERE file.status IN ('pending', 'uploading', 'validating')
      AND file.expires_at <= now()
    ORDER BY file.expires_at, file.id
    LIMIT target_limit
    FOR UPDATE SKIP LOCKED
  ), expired AS (
    UPDATE public.file_objects AS file
    SET status = 'expired', updated_at = now()
    FROM candidates
    WHERE file.workspace_id = candidates.workspace_id
      AND file.id = candidates.id
    RETURNING file.id
  )
  SELECT count(*)::integer INTO expired_count FROM expired;

  WITH candidates AS (
    SELECT file.*
    FROM public.file_objects AS file
    WHERE file.status IN ('deleted', 'expired', 'rejected', 'failed')
      AND file.expires_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.file_object_cleanup_jobs AS job
        WHERE job.storage_bucket = file.storage_bucket
          AND job.storage_object_key = file.storage_object_key
      )
    ORDER BY file.expires_at, file.id
    LIMIT target_limit
  ), queued AS (
    INSERT INTO public.file_object_cleanup_jobs (
      workspace_id, file_id, storage_bucket, storage_object_key,
      reason, available_at
    )
    SELECT candidate.workspace_id, candidate.id, candidate.storage_bucket,
      candidate.storage_object_key,
      CASE
        WHEN candidate.status = 'expired' THEN 'staging_expired'
        WHEN candidate.status IN ('rejected', 'failed') THEN 'validation_failed'
        ELSE 'chat_delete'
      END,
      now()
    FROM candidates AS candidate
    ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO queued_count FROM queued;

  WITH candidates AS (
    SELECT object.bucket_id, object.name, workspace.id AS workspace_id
    FROM storage.objects AS object
    JOIN public.workspaces AS workspace
      ON workspace.id::text = split_part(object.name, '/', 1)
    WHERE object.bucket_id = 'private-files'
      AND object.created_at <= now() - interval '24 hours'
      AND object.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND NOT EXISTS (
        SELECT 1 FROM public.file_objects AS file
        WHERE file.storage_bucket = object.bucket_id
          AND file.storage_object_key = object.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.file_object_cleanup_jobs AS job
        WHERE job.storage_bucket = object.bucket_id
          AND job.storage_object_key = object.name
      )
    ORDER BY object.created_at, object.name
    LIMIT target_limit
  ), queued AS (
    INSERT INTO public.file_object_cleanup_jobs (
      workspace_id, file_id, storage_bucket, storage_object_key,
      reason, available_at
    )
    SELECT candidate.workspace_id, NULL, candidate.bucket_id, candidate.name,
      'orphaned_object', now()
    FROM candidates AS candidate
    ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO orphan_count FROM queued;

  RETURN NEXT;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_cleanup_claim(
  target_lease_token uuid,
  target_limit integer DEFAULT 25
)
RETURNS SETOF public.file_object_cleanup_jobs
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_lease_token IS NULL OR target_limit < 1 OR target_limit > 100 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Cleanup claim is invalid.';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT job.storage_bucket, job.storage_object_key
    FROM public.file_object_cleanup_jobs AS job
    WHERE (
        job.status IN ('pending', 'retry_wait')
        AND job.available_at <= now()
      ) OR (
        job.status = 'processing'
        AND job.lease_expires_at <= now()
      )
    ORDER BY job.available_at, job.updated_at, job.storage_object_key
    LIMIT target_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.file_object_cleanup_jobs AS job
  SET status = 'processing',
      attempts = job.attempts + 1,
      lease_token = target_lease_token,
      lease_expires_at = now() + interval '5 minutes',
      last_error_code = NULL,
      updated_at = now()
  FROM candidates
  WHERE job.storage_bucket = candidates.storage_bucket
    AND job.storage_object_key = candidates.storage_object_key
  RETURNING job.*;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_cleanup_complete(
  target_storage_bucket text,
  target_storage_object_key text,
  target_lease_token uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.file_object_cleanup_jobs AS job
  SET status = 'completed',
      lease_token = NULL,
      lease_expires_at = NULL,
      last_error_code = NULL,
      completed_at = now(),
      updated_at = now()
  WHERE job.storage_bucket = target_storage_bucket
    AND job.storage_object_key = target_storage_object_key
    AND job.status = 'processing'
    AND job.lease_token = target_lease_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Cleanup lease is no longer active.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_cleanup_retry(
  target_storage_bucket text,
  target_storage_object_key text,
  target_lease_token uuid,
  target_error_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF target_error_code IS NULL OR target_error_code !~ '^[A-Z0-9_]{1,64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Cleanup retry code is invalid.';
  END IF;

  UPDATE public.file_object_cleanup_jobs AS job
  SET status = 'retry_wait',
      available_at = now() + make_interval(
        secs => LEAST(3600, 30 * (2 ^ LEAST(job.attempts, 7)))
      ),
      lease_token = NULL,
      lease_expires_at = NULL,
      last_error_code = target_error_code,
      updated_at = now()
  WHERE job.storage_bucket = target_storage_bucket
    AND job.storage_object_key = target_storage_object_key
    AND job.status = 'processing'
    AND job.lease_token = target_lease_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Cleanup lease is no longer active.';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.chat_delete(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_chat_id uuid
)
RETURNS SETOF public.chats
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  deletion_timestamp timestamptz;
  existing_deleted_at timestamptz;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Chat operation is not permitted.';
  END IF;

  SELECT chat.deleted_at INTO existing_deleted_at
  FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Chat was not found.';
  END IF;

  deletion_timestamp := COALESCE(existing_deleted_at, now());
  IF existing_deleted_at IS NULL THEN
    UPDATE public.artifacts AS artifact
    SET deleted_at = COALESCE(artifact.deleted_at, deletion_timestamp),
        updated_at = now()
    WHERE artifact.workspace_id = target_workspace_id
      AND artifact.chat_id = target_chat_id;

    INSERT INTO public.file_object_cleanup_jobs (
      workspace_id, file_id, storage_bucket, storage_object_key,
      reason, available_at
    )
    SELECT file.workspace_id, file.id, file.storage_bucket,
      file.storage_object_key, 'chat_delete',
      GREATEST(file.expires_at, now())
    FROM public.file_objects AS file
    WHERE file.workspace_id = target_workspace_id
      AND file.chat_id = target_chat_id
    ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;

    UPDATE public.file_objects AS file
    SET status = 'deleted',
        deleted_at = COALESCE(file.deleted_at, deletion_timestamp),
        updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.chat_id = target_chat_id;

    UPDATE public.generation_runs AS run
    SET cancellation_requested_at = COALESCE(
          run.cancellation_requested_at, deletion_timestamp
        ),
        updated_at = now()
    WHERE run.workspace_id = target_workspace_id
      AND run.chat_id = target_chat_id
      AND run.status IN ('queued', 'running', 'waiting');

    UPDATE public.chats AS chat
    SET deleted_at = deletion_timestamp, updated_at = now()
    WHERE chat.workspace_id = target_workspace_id
      AND chat.id = target_chat_id;
  END IF;

  RETURN QUERY
  SELECT chat.* FROM public.chats AS chat
  WHERE chat.workspace_id = target_workspace_id
    AND chat.id = target_chat_id;
END;
$$;
--> statement-breakpoint
INSERT INTO public.file_object_cleanup_jobs (
  workspace_id, file_id, storage_bucket, storage_object_key,
  reason, available_at
)
SELECT file.workspace_id, file.id, file.storage_bucket, file.storage_object_key,
  'chat_delete', GREATEST(file.expires_at, now())
FROM public.file_objects AS file
WHERE file.status = 'deleted'
ON CONFLICT (storage_bucket, storage_object_key) DO NOTHING;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.file_mark_deleted(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_cleanup_reconcile(integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_cleanup_claim(uuid, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_cleanup_complete(text, text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_cleanup_retry(text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_delete(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_mark_deleted(uuid, uuid, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_cleanup_reconcile(integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_cleanup_claim(uuid, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_cleanup_complete(text, text, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_cleanup_retry(text, text, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_delete(uuid, uuid, uuid)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
