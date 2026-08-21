BEGIN;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at)
VALUES
  ('50000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'wormhole-cleanup-a@example.invalid', now(), now()),
  ('50000000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'wormhole-cleanup-b@example.invalid', now(), now()),
  ('50000000-0000-4000-8000-0000000000a3', 'authenticated', 'authenticated', 'wormhole-cleanup-c@example.invalid', now(), now());

SET LOCAL ROLE service_role;

SELECT * FROM public.bootstrap_personal_workspace(
  '50000000-0000-4000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000093a1',
  '01900000-0000-7000-8000-0000000093b1'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '50000000-0000-4000-8000-0000000000a2',
  '01900000-0000-7000-8000-0000000093a2',
  '01900000-0000-7000-8000-0000000093b2'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '50000000-0000-4000-8000-0000000000a3',
  '01900000-0000-7000-8000-0000000093a3',
  '01900000-0000-7000-8000-0000000093b3'
);
INSERT INTO public.memberships (workspace_id, actor_id, role, status)
VALUES (
  '01900000-0000-7000-8000-0000000093b1',
  '01900000-0000-7000-8000-0000000093a2',
  'member', 'active'
);

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000093b1',
  '01900000-0000-7000-8000-0000000093a2',
  '01900000-0000-7000-8000-0000000093e1',
  '01900000-0000-7000-8000-000000009381',
  repeat('1', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000093b1/01900000-0000-7000-8000-0000000093e1',
  'member.txt', 'text/plain', 12, null, null, '{}'
);

CREATE TEMPORARY TABLE first_delete ON COMMIT DROP AS
SELECT * FROM public.file_mark_deleted(
  '01900000-0000-7000-8000-0000000093b1',
  '01900000-0000-7000-8000-0000000093a2',
  '01900000-0000-7000-8000-0000000093e1'
);
CREATE TEMPORARY TABLE repeated_delete ON COMMIT DROP AS
SELECT * FROM public.file_mark_deleted(
  '01900000-0000-7000-8000-0000000093b1',
  '01900000-0000-7000-8000-0000000093a2',
  '01900000-0000-7000-8000-0000000093e1'
);

DO $deletion$
BEGIN
  IF (SELECT status FROM first_delete) <> 'deleted'
    OR (SELECT deleted_at FROM first_delete) IS NULL
    OR (SELECT deleted_at FROM first_delete) <> (SELECT deleted_at FROM repeated_delete)
  THEN
    RAISE EXCEPTION 'file deletion was not an idempotent tombstone';
  END IF;
  IF (SELECT count(*) FROM public.file_object_cleanup_jobs
      WHERE file_id = '01900000-0000-7000-8000-0000000093e1') <> 1
  THEN
    RAISE EXCEPTION 'file deletion did not create exactly one cleanup job';
  END IF;
  IF (SELECT available_at FROM public.file_object_cleanup_jobs
      WHERE file_id = '01900000-0000-7000-8000-0000000093e1')
     <> (SELECT expires_at FROM first_delete)
  THEN
    RAISE EXCEPTION 'cleanup was not deferred through the upload capability window';
  END IF;
  BEGIN
    PERFORM public.file_read(
      '01900000-0000-7000-8000-0000000093b1',
      '01900000-0000-7000-8000-0000000093a2',
      '01900000-0000-7000-8000-0000000093e1'
    );
    RAISE EXCEPTION 'deleted file retained normal read access';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  BEGIN
    PERFORM public.file_mark_deleted(
      '01900000-0000-7000-8000-0000000093b1',
      '01900000-0000-7000-8000-0000000093a1',
      '01900000-0000-7000-8000-0000000093e1'
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'workspace owner could not idempotently administer a member file';
  END;
  BEGIN
    PERFORM public.file_mark_deleted(
      '01900000-0000-7000-8000-0000000093b1',
      '01900000-0000-7000-8000-0000000093a2',
      '01900000-0000-7000-8000-0000000093e1'
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'uploader lost idempotent delete access';
  END;
END
$deletion$;

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000093b1',
  '01900000-0000-7000-8000-0000000093a1',
  '01900000-0000-7000-8000-0000000093e2',
  '01900000-0000-7000-8000-000000009382',
  repeat('2', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000093b1/01900000-0000-7000-8000-0000000093e2',
  'owner.txt', 'text/plain', 12, null, null, '{}'
);

DO $authorization$
BEGIN
  IF has_table_privilege('anon', 'public.file_object_cleanup_jobs', 'select,insert,update,delete')
    OR has_table_privilege('authenticated', 'public.file_object_cleanup_jobs', 'select,insert,update,delete')
    OR has_function_privilege('anon', 'public.file_mark_deleted(uuid,uuid,uuid)', 'execute')
    OR has_function_privilege('authenticated', 'public.file_cleanup_claim(uuid,integer)', 'execute')
  THEN
    RAISE EXCEPTION 'browser roles received cleanup authority';
  END IF;
  BEGIN
    PERFORM public.file_mark_deleted(
      '01900000-0000-7000-8000-0000000093b1',
      '01900000-0000-7000-8000-0000000093a3',
      '01900000-0000-7000-8000-0000000093e2'
    );
    RAISE EXCEPTION 'ordinary member deleted another uploader file';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.file_mark_deleted(
      '01900000-0000-7000-8000-0000000093b1',
      '01900000-0000-7000-8000-0000000093a2',
      '01900000-0000-7000-8000-0000000093e2'
    );
    RAISE EXCEPTION 'cross-tenant actor deleted a foreign file';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$authorization$;

UPDATE public.file_object_cleanup_jobs
SET available_at = now() - interval '1 minute'
WHERE file_id = '01900000-0000-7000-8000-0000000093e1';

CREATE TEMPORARY TABLE first_claim ON COMMIT DROP AS
SELECT * FROM public.file_cleanup_claim(
  '01900000-0000-7000-8000-000000009391', 10
);
SELECT public.file_cleanup_retry(
  'private-files',
  '01900000-0000-7000-8000-0000000093b1/01900000-0000-7000-8000-0000000093e1',
  '01900000-0000-7000-8000-000000009391',
  'TEST_STORAGE_FAILURE'
);
UPDATE public.file_object_cleanup_jobs
SET available_at = now() - interval '1 minute'
WHERE file_id = '01900000-0000-7000-8000-0000000093e1';
CREATE TEMPORARY TABLE second_claim ON COMMIT DROP AS
SELECT * FROM public.file_cleanup_claim(
  '01900000-0000-7000-8000-000000009392', 10
);
SELECT public.file_cleanup_complete(
  'private-files',
  '01900000-0000-7000-8000-0000000093b1/01900000-0000-7000-8000-0000000093e1',
  '01900000-0000-7000-8000-000000009392'
);

DO $lease$
BEGIN
  IF (SELECT attempts FROM first_claim) <> 1
    OR (SELECT attempts FROM second_claim) <> 2
    OR (SELECT status FROM public.file_object_cleanup_jobs
        WHERE file_id = '01900000-0000-7000-8000-0000000093e1') <> 'completed'
  THEN
    RAISE EXCEPTION 'cleanup lease retry or completion lifecycle failed';
  END IF;
  BEGIN
    PERFORM public.file_cleanup_complete(
      'private-files',
      '01900000-0000-7000-8000-0000000093b1/01900000-0000-7000-8000-0000000093e1',
      '01900000-0000-7000-8000-000000009392'
    );
    RAISE EXCEPTION 'stale cleanup lease completed twice';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
END
$lease$;

RESET ROLE;
UPDATE public.file_objects
SET expires_at = now() - interval '1 minute'
WHERE id = '01900000-0000-7000-8000-0000000093e2';
SET LOCAL ROLE service_role;
SELECT * FROM public.file_cleanup_reconcile(10);

DO $reconciliation$
BEGIN
  IF (SELECT status FROM public.file_objects
      WHERE id = '01900000-0000-7000-8000-0000000093e2') <> 'expired'
    OR NOT EXISTS (
      SELECT 1 FROM public.file_object_cleanup_jobs
      WHERE file_id = '01900000-0000-7000-8000-0000000093e2'
        AND reason = 'staging_expired'
    )
  THEN
    RAISE EXCEPTION 'staging expiration reconciliation failed';
  END IF;
END
$reconciliation$;

ROLLBACK;
