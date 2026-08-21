BEGIN;

DO $security_boundary$
DECLARE
  target_table text;
  target_function regprocedure;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'public.artifacts',
    'public.artifact_versions',
    'public.file_objects',
    'public.file_object_cleanup_jobs',
    'public.library_entries'
  ] LOOP
    IF has_table_privilege('anon', target_table, 'select,insert,update,delete')
      OR has_table_privilege('authenticated', target_table, 'select,insert,update,delete')
    THEN
      RAISE EXCEPTION 'browser role retained W07 table authority on %', target_table;
    END IF;
  END LOOP;

  FOR target_function IN
    SELECT p.oid::regprocedure
    FROM pg_proc AS p
    JOIN pg_namespace AS namespace ON namespace.oid = p.pronamespace
    WHERE namespace.nspname = 'public'
      AND (
        p.proname LIKE 'artifact_%'
        OR p.proname LIKE 'file_%'
        OR p.proname LIKE 'library_entry_%'
      )
  LOOP
    IF has_function_privilege('anon', target_function, 'execute')
      OR has_function_privilege('authenticated', target_function, 'execute')
    THEN
      RAISE EXCEPTION 'browser role retained W07 RPC authority on %', target_function;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS namespace ON namespace.oid = p.pronamespace
    WHERE namespace.nspname = 'public'
      AND (
        p.proname LIKE 'artifact_%'
        OR p.proname LIKE 'file_%'
        OR p.proname LIKE 'library_entry_%'
      )
      AND (
        p.prosecdef
        OR NOT ('search_path=""' = ANY(COALESCE(p.proconfig, '{}'::text[])))
      )
  ) THEN
    RAISE EXCEPTION 'W07 function security mode or search path is unsafe';
  END IF;
END
$security_boundary$;

DO $storage_boundary$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'private-files'
      AND public = false
      AND file_size_limit = 20971520
  ) THEN
    RAISE EXCEPTION 'private file bucket contract is not active';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (roles::text LIKE '%anon%' OR roles::text LIKE '%authenticated%')
  ) THEN
    RAISE EXCEPTION 'browser role received direct private object policy';
  END IF;
END
$storage_boundary$;

DO $lifecycle_contract$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.file_object_cleanup_jobs'::regclass
      AND conname = 'file_object_cleanup_jobs_reason_check'
      AND pg_get_constraintdef(oid) LIKE '%library_release%'
  ) THEN
    RAISE EXCEPTION 'library release is absent from the durable cleanup contract';
  END IF;
  IF (SELECT count(*) FROM public.file_object_cleanup_jobs WHERE status <> 'completed') <> 0 THEN
    RAISE EXCEPTION 'active file cleanup jobs remain at W07 exit';
  END IF;
END
$lifecycle_contract$;

ROLLBACK;
