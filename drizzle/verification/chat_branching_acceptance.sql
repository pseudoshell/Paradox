begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'wormhole-branch-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000e2', 'authenticated', 'authenticated', 'wormhole-branch-b@example.invalid', now(), now());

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

do $browser_denial$
begin
  if has_function_privilege(
    'authenticated',
    'public.chat_branch(uuid,uuid,uuid,uuid,bigint,text,uuid[])',
    'execute'
  ) then
    raise exception 'authenticated role can invoke chat_branch';
  end if;
end
$browser_denial$;

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  'Branch source',
  'gemini-2.5-flash',
  'chat'
);

select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d1',
  'user', 'first', '[{"kind":"image","name":"one.png"}]'::jsonb, '[]'::jsonb
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d2',
  'assistant', 'second', '[]'::jsonb, '[{"url":"https://example.invalid"}]'::jsonb
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080d3',
  'user', 'not copied', '[]'::jsonb, '[]'::jsonb
);

select * from public.chat_branch(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080c2',
  1,
  'gemini-2.5-flash',
  array[
    '01900000-0000-7000-8000-0000000080e1'::uuid,
    '01900000-0000-7000-8000-0000000080e2'::uuid
  ]
);

select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c2',
  '01900000-0000-7000-8000-0000000080e4',
  'user', 'appended after branch', '[]'::jsonb, '[]'::jsonb
);

select * from public.chat_branch(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080c2',
  1,
  'gemini-2.5-flash',
  array[
    '01900000-0000-7000-8000-0000000080f1'::uuid,
    '01900000-0000-7000-8000-0000000080f2'::uuid
  ]
);

do $branch_assertions$
begin
  if not exists (
    select 1 from public.chats
    where workspace_id = '01900000-0000-7000-8000-0000000080b1'
      and id = '01900000-0000-7000-8000-0000000080c2'
      and parent_chat_id = '01900000-0000-7000-8000-0000000080c1'
      and branch_at_position = 1
      and created_by_actor_id = '01900000-0000-7000-8000-0000000080a1'
      and model_id = 'gemini-2.5-flash'
  ) then
    raise exception 'branch lineage was not persisted';
  end if;

  if (select count(*) from public.messages
      where workspace_id = '01900000-0000-7000-8000-0000000080b1'
        and chat_id = '01900000-0000-7000-8000-0000000080c2') <> 3 then
    raise exception 'branch retry after later messages is not stable';
  end if;

  if not exists (
    select 1 from public.messages
    where workspace_id = '01900000-0000-7000-8000-0000000080b1'
      and chat_id = '01900000-0000-7000-8000-0000000080c2'
      and id = '01900000-0000-7000-8000-0000000080e1'
      and position = 0 and content = 'first'
      and attachment_descriptors = '[{"kind":"image","name":"one.png"}]'::jsonb
  ) or not exists (
    select 1 from public.messages
    where workspace_id = '01900000-0000-7000-8000-0000000080b1'
      and chat_id = '01900000-0000-7000-8000-0000000080c2'
      and id = '01900000-0000-7000-8000-0000000080e2'
      and position = 1 and content = 'second'
      and source_descriptors = '[{"url":"https://example.invalid"}]'::jsonb
  ) then
    raise exception 'branch message metadata was not copied correctly';
  end if;

  if exists (
    select 1 from public.messages
    where workspace_id = '01900000-0000-7000-8000-0000000080b1'
      and chat_id = '01900000-0000-7000-8000-0000000080c2'
      and position > 2
  ) then
    raise exception 'messages after the branch point were copied';
  end if;

  begin
    perform public.chat_branch(
      '01900000-0000-7000-8000-0000000080b2',
      '01900000-0000-7000-8000-0000000080a2',
      '01900000-0000-7000-8000-0000000080c1',
      '01900000-0000-7000-8000-0000000080c3',
      0,
      'gemini-2.5-flash',
      array['01900000-0000-7000-8000-0000000080e3'::uuid]
    );
    raise exception 'cross-tenant branch unexpectedly succeeded';
  exception
    when no_data_found then null;
  end;
end
$branch_assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser RPC denied',
    'lineage persisted',
    'prefix copied with fresh IDs',
    'metadata preserved',
    'retry stable after later messages',
    'post-branch messages excluded',
    'cross-tenant branch denied'
  )
) as chat_branching_acceptance;

rollback;
