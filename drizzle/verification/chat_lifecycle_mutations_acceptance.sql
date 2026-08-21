begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'wormhole-lifecycle-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000d2', 'authenticated', 'authenticated', 'wormhole-lifecycle-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000d1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000d2',
  '01900000-0000-7000-8000-0000000070a2',
  '01900000-0000-7000-8000-0000000070b2'
);

do $browser_denial$
begin
  if has_function_privilege(
    'authenticated',
    'public.chat_rename(uuid,uuid,uuid,text)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.chat_delete(uuid,uuid,uuid)',
    'execute'
  ) then
    raise exception 'authenticated role can invoke chat lifecycle RPCs';
  end if;
end
$browser_denial$;

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  'Lifecycle chat',
  'acceptance-model',
  'chat'
);

select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070d1',
  '01900000-0000-7000-8000-0000000070d2',
  '01900000-0000-7000-8000-0000000070e1',
  '01900000-0000-7000-8000-0000000070f1',
  '01900000-0000-7000-8000-000000007091',
  repeat('a', 64),
  'google',
  'acceptance-model',
  'hello',
  '[]'::jsonb
);

select * from public.artifact_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070a3',
  '01900000-0000-7000-8000-0000000070a4',
  '01900000-0000-7000-8000-000000007092',
  repeat('b', 64),
  'Lifecycle artifact',
  'markdown-document',
  'complete',
  'markdown',
  'artifact body',
  '{}'::jsonb,
  '{}'::jsonb,
  '01900000-0000-7000-8000-0000000070d1',
  '01900000-0000-7000-8000-0000000070e1'
);

select * from public.file_reserve(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070a5',
  '01900000-0000-7000-8000-000000007093',
  repeat('c', 64),
  'chat-attachment',
  'paradox-private',
  '01900000-0000-7000-8000-0000000070b1/01900000-0000-7000-8000-0000000070a5',
  'acceptance.txt',
  'text/plain',
  10,
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070d1',
  '{}'::jsonb
);

select * from public.chat_rename(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  'Renamed lifecycle chat'
);

do $lifecycle_assertions$
declare
  first_deleted_at timestamptz;
  retry_deleted_at timestamptz;
begin
  if (
    select chat.title
    from public.chat_read(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070c1'
    ) as chat
  ) <> 'Renamed lifecycle chat' then
    raise exception 'chat rename did not persist';
  end if;

  begin
    perform public.chat_rename(
      '01900000-0000-7000-8000-0000000070b2',
      '01900000-0000-7000-8000-0000000070a2',
      '01900000-0000-7000-8000-0000000070c1',
      'Cross tenant rename'
    );
    raise exception 'cross-tenant rename unexpectedly succeeded';
  exception
    when no_data_found then null;
  end;

  select deleted.deleted_at
  into first_deleted_at
  from public.chat_delete(
    '01900000-0000-7000-8000-0000000070b1',
    '01900000-0000-7000-8000-0000000070a1',
    '01900000-0000-7000-8000-0000000070c1'
  ) as deleted;

  select deleted.deleted_at
  into retry_deleted_at
  from public.chat_delete(
    '01900000-0000-7000-8000-0000000070b1',
    '01900000-0000-7000-8000-0000000070a1',
    '01900000-0000-7000-8000-0000000070c1'
  ) as deleted;

  if first_deleted_at is null or retry_deleted_at <> first_deleted_at then
    raise exception 'chat deletion is not retry-stable';
  end if;
  if exists (
    select 1 from public.chat_list(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      10, null, null, false
    )
  ) then
    raise exception 'deleted chat remains visible in history';
  end if;
  if not exists (
    select 1 from public.artifacts
    where workspace_id = '01900000-0000-7000-8000-0000000070b1'
      and id = '01900000-0000-7000-8000-0000000070a3'
      and deleted_at = first_deleted_at
  ) then
    raise exception 'dependent artifact was not tombstoned atomically';
  end if;
  if not exists (
    select 1 from public.file_objects
    where workspace_id = '01900000-0000-7000-8000-0000000070b1'
      and id = '01900000-0000-7000-8000-0000000070a5'
      and deleted_at = first_deleted_at
  ) then
    raise exception 'dependent file metadata was not tombstoned atomically';
  end if;
  if not exists (
    select 1 from public.generation_runs
    where workspace_id = '01900000-0000-7000-8000-0000000070b1'
      and id = '01900000-0000-7000-8000-0000000070e1'
      and cancellation_requested_at = first_deleted_at
  ) then
    raise exception 'active run cancellation was not requested atomically';
  end if;
end
$lifecycle_assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser lifecycle RPCs denied',
    'rename persisted',
    'cross-tenant mutation denied',
    'delete retry stable',
    'deleted history hidden',
    'dependent metadata tombstoned',
    'active run cancellation requested'
  )
) as chat_lifecycle_mutations_acceptance;

rollback;
