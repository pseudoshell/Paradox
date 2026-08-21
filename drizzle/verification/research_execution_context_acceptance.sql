begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'wormhole-research-context-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000f2', 'authenticated', 'authenticated', 'wormhole-research-context-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f2',
  '01900000-0000-7000-8000-0000000080a2',
  '01900000-0000-7000-8000-0000000080b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080c1',
  'Research context acceptance', 'gemini-2.5-flash', 'research'
);

insert into public.messages (
  id, workspace_id, chat_id, author_actor_id, position, role, status, content
)
values
  (
    '01900000-0000-7000-8000-0000000080d1',
    '01900000-0000-7000-8000-0000000080b1',
    '01900000-0000-7000-8000-0000000080c1',
    '01900000-0000-7000-8000-0000000080a1',
    0, 'user', 'accepted', 'earlier question'
  ),
  (
    '01900000-0000-7000-8000-0000000080d2',
    '01900000-0000-7000-8000-0000000080b1',
    '01900000-0000-7000-8000-0000000080c1',
    '01900000-0000-7000-8000-0000000080a1',
    1, 'user', 'accepted', 'research this topic'
  ),
  (
    '01900000-0000-7000-8000-0000000080d3',
    '01900000-0000-7000-8000-0000000080b1',
    '01900000-0000-7000-8000-0000000080c1',
    null,
    2, 'assistant', 'streaming', ''
  );

insert into public.generation_runs (
  id, workspace_id, chat_id, initiated_by_actor_id, request_message_id,
  output_message_id, operation_type, status, idempotency_key, request_hash,
  provider, model_id, attempt
)
values (
  '01900000-0000-7000-8000-0000000080e1',
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080c1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080d2',
  '01900000-0000-7000-8000-0000000080d3',
  'research', 'queued', 'research-context-acceptance', repeat('b', 64),
  'google', 'gemini-2.5-flash', 1
);

create temporary table execution_context on commit drop as
select * from public.research_execution_messages(
  '01900000-0000-7000-8000-0000000080b1',
  '01900000-0000-7000-8000-0000000080a1',
  '01900000-0000-7000-8000-0000000080e1',
  200
);

do $acceptance$
begin
  if (select count(*) from execution_context) <> 2
    or (select id from execution_context order by position desc limit 1)
      <> '01900000-0000-7000-8000-0000000080d2'::uuid
  then
    raise exception 'research execution context is incomplete or includes output';
  end if;

  if has_function_privilege(
    'anon',
    'public.research_execution_messages(uuid,uuid,uuid,integer)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.research_execution_messages(uuid,uuid,uuid,integer)',
    'execute'
  ) or not has_function_privilege(
    'service_role',
    'public.research_execution_messages(uuid,uuid,uuid,integer)',
    'execute'
  ) then
    raise exception 'research execution context privileges are unsafe';
  end if;

  begin
    perform public.research_execution_messages(
      '01900000-0000-7000-8000-0000000080b2',
      '01900000-0000-7000-8000-0000000080a2',
      '01900000-0000-7000-8000-0000000080e1',
      200
    );
    raise exception 'cross-tenant research context unexpectedly succeeded';
  exception when no_data_found then null;
  end;

  begin
    perform public.research_execution_messages(
      '01900000-0000-7000-8000-0000000080b1',
      '01900000-0000-7000-8000-0000000080a1',
      '01900000-0000-7000-8000-0000000080e1',
      null
    );
    raise exception 'null context limit unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;
end
$acceptance$;

rollback;
