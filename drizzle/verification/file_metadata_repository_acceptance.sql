begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'wormhole-file-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000e2', 'authenticated', 'authenticated', 'wormhole-file-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000e1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000e2',
  '01900000-0000-7000-8000-0000000080a2',
  '01900000-0000-7000-8000-0000000080b2'
);
insert into public.memberships (workspace_id, actor_id, role, status)
values (
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a2',
  'member',
  'active'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  'File metadata acceptance', 'acceptance-model', 'chat'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000080b2',
  '01900000-0000-7000-8000-0000000080a2',
  '01900000-0000-7000-8000-0000000080c2',
  'Foreign file metadata', 'acceptance-model', 'chat'
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d1',
  'user', 'attachment source', '[]', '[]'
);

do $privileges$
begin
  if has_table_privilege('anon', 'public.file_objects', 'select,insert,update,delete') then
    raise exception 'anonymous file metadata access is permitted';
  end if;
  if has_table_privilege('authenticated', 'public.file_objects', 'insert,update,delete') then
    raise exception 'authenticated direct file metadata mutation is permitted';
  end if;
  if has_table_privilege('service_role', 'public.file_objects', 'update,delete') then
    raise exception 'service role has premature file transition or deletion privileges';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.file_reserve(uuid,uuid,uuid,text,text,text,text,text,text,text,bigint,uuid,uuid,jsonb)',
    'execute'
  ) then
    raise exception 'authenticated role can invoke file reservation';
  end if;
end
$privileges$;

create temporary table first_reservation on commit drop as
select * from public.file_reserve(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080e1',
  '01900000-0000-7000-8000-000000008081',
  repeat('1', 64), 'chat-attachment', 'private-files',
  '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e1',
  'photo.png', 'image/png', 42,
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d1',
  '{"source":"composer"}'
);

-- A retry supplies a new proposed ID and path but resolves the original row.
create temporary table reservation_retry on commit drop as
select * from public.file_reserve(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080e2',
  '01900000-0000-7000-8000-000000008081',
  repeat('1', 64), 'chat-attachment', 'private-files',
  '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e2',
  'photo.png', 'image/png', 42,
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d1',
  '{"source":"composer"}'
);

select * from public.file_reserve(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080e3',
  '01900000-0000-7000-8000-000000008082',
  repeat('2', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e3',
  'notes.pdf', 'application/pdf', 1024, null, null, '{}'
);

-- Idempotency is actor-scoped inside a workspace.
select * from public.file_reserve(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a2',
  '01900000-0000-7000-8000-0000000080e4',
  '01900000-0000-7000-8000-000000008081',
  repeat('3', 64), 'library-document', 'private-files',
  '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e4',
  'shared.txt', 'text/plain', 12, null, null, '{}'
);

do $guards$
begin
  begin
    perform public.file_reserve(
      '01900000-0000-7000-8000-0000000080b1',
      '01900000-0000-7000-8000-0000000080a1',
      '01900000-0000-7000-8000-0000000080e5',
      '01900000-0000-7000-8000-000000008081',
      repeat('9', 64), 'chat-attachment', 'private-files',
      '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e5',
      'changed.png', 'image/png', 43,
      '01900000-0000-7000-8000-0000000080c1', null, '{}'
    );
    raise exception 'mismatched reservation retry unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.file_reserve(
      '01900000-0000-7000-8000-0000000080b1',
      '01900000-0000-7000-8000-0000000080a1',
      '01900000-0000-7000-8000-0000000080e5',
      '01900000-0000-7000-8000-000000008083',
      repeat('4', 64), 'chat-attachment', 'private-files',
      '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e5',
      'foreign.png', 'image/png', 1,
      '01900000-0000-7000-8000-0000000080c2', null, '{}'
    );
    raise exception 'cross-tenant chat reference unexpectedly succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.file_read(
      '01900000-0000-7000-8000-0000000080b2',
      '01900000-0000-7000-8000-0000000080a2',
      '01900000-0000-7000-8000-0000000080e1'
    );
    raise exception 'cross-tenant file read unexpectedly succeeded';
  exception when no_data_found then null;
  end;
  begin
    insert into public.file_objects (
      id, workspace_id, uploaded_by_actor_id, chat_id, purpose,
      storage_bucket, storage_object_key, original_filename, mime_type,
      declared_byte_size, idempotency_key, request_hash, expires_at
    ) values (
      '01900000-0000-7000-8000-0000000080e6',
      '01900000-0000-7000-8000-0000000080b1',
      '01900000-0000-7000-8000-0000000080a1',
      '01900000-0000-7000-8000-0000000080c2',
      'chat-attachment', 'private-files',
      '01900000-0000-7000-8000-0000000080b1/01900000-0000-7000-8000-0000000080e6',
      'foreign.png', 'image/png', 1,
      '01900000-0000-7000-8000-000000008084', repeat('4', 64),
      now() + interval '24 hours'
    );
    raise exception 'cross-tenant file foreign key unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
end
$guards$;

create temporary table first_page on commit drop as
select * from public.file_list(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  null, null, null, 1, null, null
);
create temporary table second_page on commit drop as
select listed.*
from first_page AS cursor
cross join lateral public.file_list(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  null, null, null, 1, cursor.created_at, cursor.id
) AS listed;

do $assertions$
begin
  if (select id from reservation_retry) <> (select id from first_reservation) then
    raise exception 'reservation retry did not return the original row';
  end if;
  if (select count(*) from public.file_objects) <> 3 then
    raise exception 'unexpected file metadata row count';
  end if;
  if (
    select count(*) from first_reservation
    where status = 'pending'
      and verified_byte_size is null
      and checksum_sha256 is null
      and expires_at > created_at
      and expires_at <= created_at + interval '24 hours 1 minute'
      and storage_object_key = workspace_id::text || '/' || id::text
  ) <> 1 then
    raise exception 'pending reservation metadata is invalid';
  end if;
  if (select count(*) from first_page) <> 1
    or (select count(*) from second_page) <> 1
    or (select id from first_page) = (select id from second_page)
  then
    raise exception 'file cursor pagination is invalid';
  end if;
  if (
    select count(*) from public.file_list(
      '01900000-0000-7000-8000-0000000080b1',
      '01900000-0000-7000-8000-0000000080a1',
      '01900000-0000-7000-8000-0000000080c1',
      'chat-attachment', 'pending', 10, null, null
    )
  ) <> 1 then
    raise exception 'file list filters are invalid';
  end if;
end
$assertions$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-0000000000e1', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"40000000-0000-4000-8000-0000000000e1","role":"authenticated","is_anonymous":false}',
  true
);

do $rls$
begin
  if (select count(*) from public.file_objects) <> 3 then
    raise exception 'member file metadata read failed';
  end if;
  if exists (
    select 1 from public.file_objects
    where workspace_id = '01900000-0000-7000-8000-0000000080b2'
  ) then
    raise exception 'file metadata RLS leaked a foreign workspace';
  end if;
end
$rls$;

reset role;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'anonymous access denied',
    'browser mutations denied',
    'service role has reservation-only table privileges',
    'workspace RLS isolates metadata',
    'cross-tenant references are structurally rejected',
    'storage keys are opaque and server-shaped',
    'pending records expire within 24 hours',
    'same-key retries return the original reservation',
    'changed retries are rejected',
    'idempotency is actor-scoped',
    'cursor pagination is deterministic',
    'file lists are bounded and filterable'
  )
) as file_metadata_repository_acceptance;

rollback;
