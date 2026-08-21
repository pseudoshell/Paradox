BEGIN;

DO $bucket$
DECLARE
  configured_bucket storage.buckets%ROWTYPE;
BEGIN
  SELECT bucket.* INTO configured_bucket
  FROM storage.buckets AS bucket
  WHERE bucket.id = 'private-files';
  IF NOT FOUND
    OR configured_bucket.name <> 'private-files'
    OR configured_bucket.public
    OR configured_bucket.file_size_limit <> 20971520
  THEN
    RAISE EXCEPTION 'private file bucket configuration is invalid';
  END IF;
END
$bucket$;

DO $privileges$
BEGIN
  IF has_function_privilege(
    'anon',
    'public.file_begin_upload(uuid,uuid,uuid)',
    'execute'
  ) OR has_function_privilege(
    'authenticated',
    'public.file_begin_upload(uuid,uuid,uuid)',
    'execute'
  ) THEN
    RAISE EXCEPTION 'untrusted role can begin a private file upload';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.file_begin_upload(uuid,uuid,uuid)',
    'execute'
  ) THEN
    RAISE EXCEPTION 'service role cannot invoke the upload transition';
  END IF;
END
$privileges$;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at)
VALUES
  ('40000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'wormhole-grant-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000f2', 'authenticated', 'authenticated', 'wormhole-grant-b@example.invalid', now(), now());

SET LOCAL ROLE service_role;

SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090b1'
);
SELECT * FROM public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f2',
  '01900000-0000-7000-8000-0000000090a2',
  '01900000-0000-7000-8000-0000000090b2'
);
INSERT INTO public.memberships (workspace_id, actor_id, role, status)
VALUES (
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a2',
  'member',
  'active'
);

SELECT * FROM public.file_reserve(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e1',
  '01900000-0000-7000-8000-000000009081',
  repeat('1', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000090b1/01900000-0000-7000-8000-0000000090e1',
  'document.pdf', 'application/pdf', 42, null, null, '{}'
);

CREATE TEMPORARY TABLE first_transition ON COMMIT DROP AS
SELECT * FROM public.file_begin_upload(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e1'
);
CREATE TEMPORARY TABLE retry_transition ON COMMIT DROP AS
SELECT * FROM public.file_begin_upload(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e1'
);

DO $guards$
BEGIN
  IF (SELECT status FROM first_transition) <> 'uploading'
    OR (SELECT status FROM retry_transition) <> 'uploading'
  THEN
    RAISE EXCEPTION 'upload transition is not idempotent';
  END IF;

  BEGIN
    PERFORM public.file_begin_upload(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090e1'
    );
    RAISE EXCEPTION 'another workspace member obtained the uploader transition';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.file_begin_upload(
      '01900000-0000-7000-8000-0000000090b2',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090e1'
    );
    RAISE EXCEPTION 'cross-tenant guessed file id obtained an upload transition';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
END
$guards$;

ROLLBACK;
