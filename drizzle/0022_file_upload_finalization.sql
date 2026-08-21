ALTER TABLE public.file_objects
  ADD CONSTRAINT file_objects_ready_verification_check
  CHECK (
    status <> 'ready'
    OR (verified_byte_size IS NOT NULL AND checksum_sha256 IS NOT NULL)
  );
--> statement-breakpoint
DROP INDEX public.file_objects_staging_expiry_idx;
CREATE INDEX file_objects_staging_expiry_idx
  ON public.file_objects (expires_at, id)
  WHERE status IN ('pending', 'uploading', 'validating');
--> statement-breakpoint
GRANT UPDATE (
  status,
  verified_byte_size,
  checksum_sha256,
  ready_at,
  updated_at
) ON TABLE public.file_objects TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.file_begin_validation(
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
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  SELECT file.* INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
    AND file.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;
  IF target_file.uploaded_by_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  IF target_file.status = 'uploading' THEN
    IF target_file.expires_at <= now() THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'The file is not available for validation.';
    END IF;
    UPDATE public.file_objects AS file
    SET status = 'validating', updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id;
  ELSIF target_file.status NOT IN ('validating', 'ready') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'The file is not available for validation.';
  END IF;

  RETURN QUERY
  SELECT file.* FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_complete_validation(
  target_workspace_id uuid,
  target_actor_id uuid,
  target_file_id uuid,
  target_verified_byte_size bigint,
  target_mime_type text,
  target_checksum_sha256 text
)
RETURNS SETOF public.file_objects
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_file public.file_objects%ROWTYPE;
BEGIN
  IF target_verified_byte_size IS NULL
    OR target_verified_byte_size NOT BETWEEN 0 AND 20971520
    OR target_mime_type IS NULL
    OR target_mime_type !~* '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
    OR target_checksum_sha256 IS NULL
    OR target_checksum_sha256 !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'File verification is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  SELECT file.* INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
    AND file.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;
  IF target_file.uploaded_by_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  IF target_file.status = 'ready' THEN
    IF target_file.verified_byte_size <> target_verified_byte_size
      OR target_file.mime_type <> lower(target_mime_type)
      OR target_file.checksum_sha256 <> target_checksum_sha256
    THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'File verification conflicts with ready metadata.';
    END IF;
  ELSIF target_file.status = 'validating' THEN
    IF target_file.declared_byte_size <> target_verified_byte_size
      OR target_file.mime_type <> lower(target_mime_type)
    THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'File verification does not match its reservation.';
    END IF;
    UPDATE public.file_objects AS file
    SET verified_byte_size = target_verified_byte_size,
        checksum_sha256 = target_checksum_sha256,
        status = 'ready',
        ready_at = now(),
        updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'The file is not available for validation.';
  END IF;

  RETURN QUERY
  SELECT file.* FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.file_reject_validation(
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
    SELECT 1 FROM public.memberships AS membership
    WHERE membership.workspace_id = target_workspace_id
      AND membership.actor_id = target_actor_id
      AND membership.status = 'active'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  SELECT file.* INTO target_file
  FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id
    AND file.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'File metadata was not found.';
  END IF;
  IF target_file.uploaded_by_actor_id <> target_actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'File validation is not permitted.';
  END IF;

  IF target_file.status = 'validating' THEN
    UPDATE public.file_objects AS file
    SET status = 'rejected', updated_at = now()
    WHERE file.workspace_id = target_workspace_id
      AND file.id = target_file_id;
  ELSIF target_file.status <> 'rejected' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'The file is not available for rejection.';
  END IF;

  RETURN QUERY
  SELECT file.* FROM public.file_objects AS file
  WHERE file.workspace_id = target_workspace_id
    AND file.id = target_file_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.file_begin_validation(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_complete_validation(uuid, uuid, uuid, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.file_reject_validation(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_begin_validation(uuid, uuid, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_complete_validation(uuid, uuid, uuid, bigint, text, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.file_reject_validation(uuid, uuid, uuid)
  TO service_role;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
