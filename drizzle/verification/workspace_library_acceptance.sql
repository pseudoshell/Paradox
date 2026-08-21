BEGIN;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at)
VALUES
  ('60000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'wormhole-library-a@example.invalid', now(), now()),
  ('60000000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'wormhole-library-b@example.invalid', now(), now());

SET LOCAL ROLE service_role;
SELECT * FROM public.bootstrap_personal_workspace(
  '60000000-0000-4000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094b1'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '60000000-0000-4000-8000-0000000000a2',
  '01900000-0000-7000-8000-0000000094a2',
  '01900000-0000-7000-8000-0000000094b2'
);
INSERT INTO public.memberships (workspace_id, actor_id, role, status)
VALUES (
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a2',
  'member', 'active'
);
SELECT * FROM public.chat_create(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094c1',
  'Library acceptance', 'acceptance-model', 'chat'
);
SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094f1',
  '01900000-0000-7000-8000-000000009491',
  repeat('1', 64), 'chat-attachment', 'private-files',
  '01900000-0000-7000-8000-0000000094b1/01900000-0000-7000-8000-0000000094f1',
  'reference.pdf', 'application/pdf', 12,
  '01900000-0000-7000-8000-0000000094c1', null, '{}'
);
SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094f2',
  '01900000-0000-7000-8000-000000009492',
  repeat('2', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000094b1/01900000-0000-7000-8000-0000000094f2',
  'pending.txt', 'text/plain', 7, null, null, '{}'
);
RESET ROLE;
UPDATE public.file_objects
SET status = 'ready', verified_byte_size = declared_byte_size,
    checksum_sha256 = repeat('a', 64), ready_at = now(), updated_at = now()
WHERE id = '01900000-0000-7000-8000-0000000094f1';
SET LOCAL ROLE service_role;
SELECT * FROM public.artifact_create(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094c1',
  '01900000-0000-7000-8000-0000000094d1',
  '01900000-0000-7000-8000-0000000094e1',
  '01900000-0000-7000-8000-000000009493',
  repeat('3', 64), 'Saved research', 'deep-research-report', 'complete',
  'markdown', '# Complete', '{}', '{}', null, null
);

CREATE TEMPORARY TABLE created_file_entry ON COMMIT DROP AS
SELECT * FROM public.library_entry_create(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094a3',
  'file', '01900000-0000-7000-8000-0000000094f1', null,
  null, '{"pinned":true}',
  '01900000-0000-7000-8000-000000009494', repeat('4', 64)
);
CREATE TEMPORARY TABLE replayed_file_entry ON COMMIT DROP AS
SELECT * FROM public.library_entry_create(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094aa',
  'file', '01900000-0000-7000-8000-0000000094f1', null,
  null, '{"pinned":true}',
  '01900000-0000-7000-8000-000000009494', repeat('4', 64)
);
CREATE TEMPORARY TABLE created_artifact_entry ON COMMIT DROP AS
SELECT * FROM public.library_entry_create(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094a4',
  'artifact', null, '01900000-0000-7000-8000-0000000094d1',
  'Research favorite', '{}',
  '01900000-0000-7000-8000-000000009495', repeat('5', 64)
);

DO $guards$
BEGIN
  IF (SELECT id FROM created_file_entry) <> (SELECT id FROM replayed_file_entry)
    OR (SELECT display_name FROM created_file_entry) <> 'reference.pdf'
  THEN
    RAISE EXCEPTION 'library creation was not stable or did not derive display metadata';
  END IF;
  IF (SELECT count(*) FROM public.library_entry_list(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a2', null, 10, null, null
    )) <> 2
  THEN
    RAISE EXCEPTION 'active workspace member could not list lightweight library metadata';
  END IF;
  BEGIN
    PERFORM public.library_entry_create(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a1',
      '01900000-0000-7000-8000-0000000094a5',
      'file', '01900000-0000-7000-8000-0000000094f2', null, null, '{}',
      '01900000-0000-7000-8000-000000009496', repeat('6', 64)
    );
    RAISE EXCEPTION 'pending file became a library source';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL;
  END;
  BEGIN
    PERFORM public.library_entry_create(
      '01900000-0000-7000-8000-0000000094b2',
      '01900000-0000-7000-8000-0000000094a2',
      '01900000-0000-7000-8000-0000000094a6',
      'file', '01900000-0000-7000-8000-0000000094f1', null, null, '{}',
      '01900000-0000-7000-8000-000000009497', repeat('7', 64)
    );
    RAISE EXCEPTION 'cross-tenant file became a library source';
  EXCEPTION WHEN SQLSTATE 'P0004' THEN NULL;
  END;
  BEGIN
    PERFORM public.library_entry_create(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a2',
      '01900000-0000-7000-8000-0000000094a7',
      'file', '01900000-0000-7000-8000-0000000094f1', null, null, '{}',
      '01900000-0000-7000-8000-000000009498', repeat('8', 64)
    );
    RAISE EXCEPTION 'duplicate active source reference was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.file_mark_deleted(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a1',
      '01900000-0000-7000-8000-0000000094f1'
    );
    RAISE EXCEPTION 'referenced file was explicitly deleted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL;
  END;
  BEGIN
    PERFORM public.library_entry_delete(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a2',
      (SELECT id FROM created_file_entry)
    );
    RAISE EXCEPTION 'ordinary member deleted another actor library entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$guards$;

RESET ROLE;
DO $structural_isolation$
BEGIN
  BEGIN
    INSERT INTO public.library_entries (
      id, workspace_id, created_by_actor_id, source_type, file_id,
      display_name, idempotency_key, request_hash
    ) VALUES (
      '01900000-0000-7000-8000-0000000094a8',
      '01900000-0000-7000-8000-0000000094b2',
      '01900000-0000-7000-8000-0000000094a2', 'file',
      '01900000-0000-7000-8000-0000000094f1', 'foreign',
      '01900000-0000-7000-8000-000000009499', repeat('9', 64)
    );
    RAISE EXCEPTION 'cross-tenant composite reference was accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$structural_isolation$;
SET LOCAL ROLE service_role;

DO $privileges$
BEGIN
  IF has_table_privilege('anon', 'public.library_entries', 'select,insert,update,delete')
    OR has_table_privilege('authenticated', 'public.library_entries', 'select,insert,update,delete')
    OR has_function_privilege('anon', 'public.library_entry_read(uuid,uuid,uuid)', 'execute')
    OR has_function_privilege('authenticated', 'public.library_entry_create(uuid,uuid,uuid,text,uuid,uuid,text,jsonb,text,text)', 'execute')
  THEN
    RAISE EXCEPTION 'browser roles received direct library authority';
  END IF;
END
$privileges$;

SELECT * FROM public.chat_delete(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  '01900000-0000-7000-8000-0000000094c1'
);
DO $preservation$
BEGIN
  IF (SELECT status FROM public.file_objects
      WHERE id = '01900000-0000-7000-8000-0000000094f1') <> 'ready'
    OR (SELECT deleted_at FROM public.artifacts
        WHERE id = '01900000-0000-7000-8000-0000000094d1') IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.file_object_cleanup_jobs
      WHERE file_id = '01900000-0000-7000-8000-0000000094f1'
    )
  THEN
    RAISE EXCEPTION 'chat deletion did not preserve active library sources';
  END IF;
END
$preservation$;

CREATE TEMPORARY TABLE deleted_file_entry ON COMMIT DROP AS
SELECT * FROM public.library_entry_delete(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  (SELECT id FROM created_file_entry)
);
CREATE TEMPORARY TABLE repeated_file_delete ON COMMIT DROP AS
SELECT * FROM public.library_entry_delete(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  (SELECT id FROM created_file_entry)
);
SELECT * FROM public.library_entry_delete(
  '01900000-0000-7000-8000-0000000094b1',
  '01900000-0000-7000-8000-0000000094a1',
  (SELECT id FROM created_artifact_entry)
);

DO $release$
BEGIN
  IF (SELECT deleted_at FROM deleted_file_entry) IS NULL
    OR (SELECT deleted_at FROM deleted_file_entry)
      <> (SELECT deleted_at FROM repeated_file_delete)
    OR (SELECT status FROM public.file_objects
        WHERE id = '01900000-0000-7000-8000-0000000094f1') <> 'deleted'
    OR NOT EXISTS (
      SELECT 1 FROM public.file_object_cleanup_jobs
      WHERE file_id = '01900000-0000-7000-8000-0000000094f1'
        AND reason = 'library_release'
    )
    OR (SELECT deleted_at FROM public.artifacts
        WHERE id = '01900000-0000-7000-8000-0000000094d1') IS NULL
  THEN
    RAISE EXCEPTION 'last-reference release did not tombstone its source';
  END IF;
  BEGIN
    PERFORM public.library_entry_read(
      '01900000-0000-7000-8000-0000000094b1',
      '01900000-0000-7000-8000-0000000094a1',
      (SELECT id FROM created_file_entry)
    );
    RAISE EXCEPTION 'deleted library entry retained normal read access';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
END
$release$;

ROLLBACK;
