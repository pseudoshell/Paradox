BEGIN;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at)
VALUES
  ('40000000-0000-4000-8000-0000000000f5', 'authenticated', 'authenticated', 'wormhole-download-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000f6', 'authenticated', 'authenticated', 'wormhole-download-b@example.invalid', now(), now());

SET LOCAL ROLE service_role;

SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f5',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092b1'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f6',
  '01900000-0000-7000-8000-0000000092a2',
  '01900000-0000-7000-8000-0000000092b2'
);
INSERT INTO public.memberships (workspace_id, actor_id, role, status)
VALUES (
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a2',
  'member',
  'active'
);

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092e1',
  '01900000-0000-7000-8000-000000009281',
  repeat('1', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000092b1/01900000-0000-7000-8000-0000000092e1',
  'document.pdf', 'application/pdf', 42, null, null, '{}'
);
SELECT * FROM public.file_begin_upload(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092e1'
);
SELECT * FROM public.file_begin_validation(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092e1'
);
SELECT * FROM public.file_complete_validation(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092e1',
  42, 'application/pdf', repeat('a', 64)
);

CREATE TEMPORARY TABLE member_read ON COMMIT DROP AS
SELECT * FROM public.file_read(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a2',
  '01900000-0000-7000-8000-0000000092e1'
);

DO $authorization$
BEGIN
  IF has_table_privilege('anon', 'public.file_objects', 'select') THEN
    RAISE EXCEPTION 'anonymous role has direct private file metadata access';
  END IF;
  IF (SELECT status FROM member_read) <> 'ready'
    OR (SELECT deleted_at FROM member_read) IS NOT NULL
  THEN
    RAISE EXCEPTION 'active workspace member did not resolve the ready file';
  END IF;

  BEGIN
    PERFORM public.file_read(
      '01900000-0000-7000-8000-0000000092b2',
      '01900000-0000-7000-8000-0000000092a2',
      '01900000-0000-7000-8000-0000000092e1'
    );
    RAISE EXCEPTION 'cross-tenant guessed file id unexpectedly resolved';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;

  UPDATE public.memberships
  SET status = 'revoked'
  WHERE workspace_id = '01900000-0000-7000-8000-0000000092b1'
    AND actor_id = '01900000-0000-7000-8000-0000000092a2';
  BEGIN
    PERFORM public.file_read(
      '01900000-0000-7000-8000-0000000092b1',
      '01900000-0000-7000-8000-0000000092a2',
      '01900000-0000-7000-8000-0000000092e1'
    );
    RAISE EXCEPTION 'inactive member unexpectedly retained file access';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$authorization$;

ROLLBACK;
