BEGIN;

DO $privileges$
BEGIN
  IF has_function_privilege('anon', 'public.file_begin_validation(uuid,uuid,uuid)', 'execute')
    OR has_function_privilege('authenticated', 'public.file_begin_validation(uuid,uuid,uuid)', 'execute')
    OR has_function_privilege('anon', 'public.file_complete_validation(uuid,uuid,uuid,bigint,text,text)', 'execute')
    OR has_function_privilege('authenticated', 'public.file_complete_validation(uuid,uuid,uuid,bigint,text,text)', 'execute')
    OR has_function_privilege('anon', 'public.file_reject_validation(uuid,uuid,uuid)', 'execute')
    OR has_function_privilege('authenticated', 'public.file_reject_validation(uuid,uuid,uuid)', 'execute')
  THEN
    RAISE EXCEPTION 'an untrusted role can invoke file finalization functions';
  END IF;
END
$privileges$;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at)
VALUES
  ('40000000-0000-4000-8000-0000000000f3', 'authenticated', 'authenticated', 'wormhole-finalize-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000f4', 'authenticated', 'authenticated', 'wormhole-finalize-b@example.invalid', now(), now());

SET LOCAL ROLE service_role;

SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f3',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091b1'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f4',
  '01900000-0000-7000-8000-0000000091a2',
  '01900000-0000-7000-8000-0000000091b2'
);
INSERT INTO public.memberships (workspace_id, actor_id, role, status)
VALUES (
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a2',
  'member',
  'active'
);

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e1',
  '01900000-0000-7000-8000-000000009181',
  repeat('1', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000091b1/01900000-0000-7000-8000-0000000091e1',
  'document.pdf', 'application/pdf', 42, null, null, '{}'
);
SELECT * FROM public.file_begin_upload(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e1'
);
CREATE TEMPORARY TABLE validating_file ON COMMIT DROP AS
SELECT * FROM public.file_begin_validation(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e1'
);

DO $validation_guards$
BEGIN
  IF (SELECT status FROM validating_file) <> 'validating' THEN
    RAISE EXCEPTION 'file did not enter validating state';
  END IF;
  BEGIN
    PERFORM public.file_begin_validation(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a2',
      '01900000-0000-7000-8000-0000000091e1'
    );
    RAISE EXCEPTION 'another member validated the uploader file';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.file_begin_validation(
      '01900000-0000-7000-8000-0000000091b2',
      '01900000-0000-7000-8000-0000000091a2',
      '01900000-0000-7000-8000-0000000091e1'
    );
    RAISE EXCEPTION 'cross-tenant guessed file entered validation';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  BEGIN
    PERFORM public.file_complete_validation(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a1',
      '01900000-0000-7000-8000-0000000091e1',
      41, 'application/pdf', repeat('a', 64)
    );
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'mismatched verified size reached ready';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;
END
$validation_guards$;

CREATE TEMPORARY TABLE ready_file ON COMMIT DROP AS
SELECT * FROM public.file_complete_validation(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e1',
  42, 'application/pdf', repeat('a', 64)
);
CREATE TEMPORARY TABLE ready_retry ON COMMIT DROP AS
SELECT * FROM public.file_complete_validation(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e1',
  42, 'application/pdf', repeat('a', 64)
);

DO $ready_guards$
BEGIN
  IF (SELECT status FROM ready_file) <> 'ready'
    OR (SELECT verified_byte_size FROM ready_file) <> 42
    OR (SELECT checksum_sha256 FROM ready_file) <> repeat('a', 64)
    OR (SELECT ready_at FROM ready_file) IS NULL
    OR (SELECT status FROM ready_retry) <> 'ready'
  THEN
    RAISE EXCEPTION 'ready publication is incomplete or not idempotent';
  END IF;
  BEGIN
    PERFORM public.file_complete_validation(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a1',
      '01900000-0000-7000-8000-0000000091e1',
      42, 'application/pdf', repeat('b', 64)
    );
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'conflicting ready retry unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;
END
$ready_guards$;

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e2',
  '01900000-0000-7000-8000-000000009182',
  repeat('2', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000091b1/01900000-0000-7000-8000-0000000091e2',
  'rejected.txt', 'text/plain', 8, null, null, '{}'
);
SELECT * FROM public.file_begin_upload(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e2'
);
SELECT * FROM public.file_begin_validation(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e2'
);
CREATE TEMPORARY TABLE rejected_file ON COMMIT DROP AS
SELECT * FROM public.file_reject_validation(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091e2'
);

DO $rejection_guards$
BEGIN
  IF (SELECT status FROM rejected_file) <> 'rejected' THEN
    RAISE EXCEPTION 'mismatched file was not rejected';
  END IF;
  BEGIN
    PERFORM public.file_complete_validation(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a1',
      '01900000-0000-7000-8000-0000000091e2',
      8, 'text/plain', repeat('c', 64)
    );
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'rejected file unexpectedly reached ready';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;
END
$rejection_guards$;

ROLLBACK;
