INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
) VALUES (
  'private-files',
  'private-files',
  false,
  20971520,
  NULL
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
--> statement-breakpoint
DROP INDEX IF EXISTS public.file_objects_pending_expiry_idx;
CREATE INDEX file_objects_staging_expiry_idx
  ON public.file_objects (expires_at, id)
  WHERE status IN ('pending', 'uploading');
--> statement-breakpoint
CREATE FUNCTION public.file_begin_upload(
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
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'File upload is not permitted.';
  END IF;

  SELECT file.*
  INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
    AND file.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'File metadata was not found.';
  END IF;
  IF target_file.uploaded_by_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'File upload is not permitted.';
  END IF;
  IF target_file.expires_at <= now()
    OR target_file.status NOT IN ('pending', 'uploading')
  THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'The file is not available for upload.';
  END IF;

  IF target_file.status = 'pending' THEN
    UPDATE public.file_objects AS file
    SET status = 'uploading', updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id;
  END IF;

  RETURN QUERY
  SELECT file.*
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.file_begin_upload(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_begin_upload(uuid, uuid, uuid)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
