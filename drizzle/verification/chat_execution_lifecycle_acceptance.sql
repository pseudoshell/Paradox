begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('50000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'wormhole-execution-a@example.invalid', now(), now()),
  ('50000000-0000-4000-8000-0000000000d2', 'authenticated', 'authenticated', 'wormhole-execution-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '50000000-0000-4000-8000-0000000000d1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090b1'
);
select * from public.bootstrap_personal_workspace(
  '50000000-0000-4000-8000-0000000000d2',
  '01900000-0000-7000-8000-0000000090a2',
  '01900000-0000-7000-8000-0000000090b2'
);
insert into public.memberships (workspace_id, actor_id, role, status)
values (
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a2',
  'member',
  'active'
);

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c1',
  'Execution success', 'acceptance-model', 'chat'
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c1',
  '01900000-0000-7000-8000-0000000090d1',
  '01900000-0000-7000-8000-0000000090d2',
  '01900000-0000-7000-8000-0000000090e1',
  '01900000-0000-7000-8000-0000000090f1',
  '01900000-0000-7000-8000-000000009091',
  repeat('1', 64), 'google', 'acceptance-model', 'first request', '[]'::jsonb
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c1',
  '01900000-0000-7000-8000-0000000090d3',
  '01900000-0000-7000-8000-0000000090d4',
  '01900000-0000-7000-8000-0000000090e2',
  '01900000-0000-7000-8000-0000000090f2',
  '01900000-0000-7000-8000-000000009092',
  repeat('2', 64), 'google', 'acceptance-model', 'second request', '[]'::jsonb
);

do $context_guards$
declare
  positions bigint[];
  contents text[];
begin
  select array_agg(message.position order by message.position),
    array_agg(message.content order by message.position)
  into positions, contents
  from public.chat_execution_messages(
    '01900000-0000-7000-8000-0000000090b1',
    '01900000-0000-7000-8000-0000000090a1',
    '01900000-0000-7000-8000-0000000090e2',
    200
  ) as message;
  if positions <> array[0, 2]::bigint[]
    or contents <> array['first request', 'second request']::text[]
  then
    raise exception 'execution context was not bounded to authoritative request history: %, %', positions, contents;
  end if;

  begin
    perform public.chat_execution_messages(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090e2',
      200
    );
    raise exception 'non-initiator execution context read unexpectedly succeeded';
  exception when no_data_found then null;
  end;

  begin
    perform public.chat_execution_messages(
      '01900000-0000-7000-8000-0000000090b2',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090e2',
      200
    );
    raise exception 'cross-tenant execution context read unexpectedly succeeded';
  exception when no_data_found then null;
  end;
end
$context_guards$;

select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e2',
  '01900000-0000-7000-8000-0000000090f3',
  'queued', 'running', 'run.started', 'paradox.chat', 'execution.started.v1',
  repeat('3', 64), 1, null,
  '{"chatId":"01900000-0000-7000-8000-0000000090c1","outputMessageId":"01900000-0000-7000-8000-0000000090d4"}'::jsonb,
  '{"outputBytes":0,"outputMessageId":"01900000-0000-7000-8000-0000000090d4"}'::jsonb,
  null, null, null, null
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e2',
  '01900000-0000-7000-8000-0000000090f4',
  'running', 'succeeded', 'run.succeeded', 'paradox.chat', 'execution.succeeded.v1',
  repeat('4', 64), 1, null,
  '{"chatId":"01900000-0000-7000-8000-0000000090c1","outputMessageId":"01900000-0000-7000-8000-0000000090d4"}'::jsonb,
  '{"outputBytes":14,"outputMessageId":"01900000-0000-7000-8000-0000000090d4"}'::jsonb,
  null, 'durable answer', null, null
);

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c2',
  'Execution failure', 'acceptance-model', 'chat'
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c2',
  '01900000-0000-7000-8000-0000000090d5',
  '01900000-0000-7000-8000-0000000090d6',
  '01900000-0000-7000-8000-0000000090e3',
  '01900000-0000-7000-8000-0000000090f5',
  '01900000-0000-7000-8000-000000009093',
  repeat('5', 64), 'google', 'acceptance-model', 'fail request', '[]'::jsonb
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e3', '01900000-0000-7000-8000-0000000090f6',
  'queued', 'running', 'run.started', 'paradox.chat', 'execution.started.v1', repeat('6', 64), 1,
  null, '{}', '{"outputBytes":0}'::jsonb, null, null, null, null
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e3', '01900000-0000-7000-8000-0000000090f7',
  'running', 'failed', 'run.failed', 'paradox.chat', 'execution.failed.v1', repeat('7', 64), 1,
  null, '{}', '{"outputBytes":7}'::jsonb, null, 'partial', 'CHAT_STREAM_FAILED', 'The model response could not be completed.'
);

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c3', 'Execution cancellation', 'acceptance-model', 'chat'
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c3',
  '01900000-0000-7000-8000-0000000090d7', '01900000-0000-7000-8000-0000000090d8',
  '01900000-0000-7000-8000-0000000090e4', '01900000-0000-7000-8000-0000000090f8',
  '01900000-0000-7000-8000-000000009094', repeat('8', 64),
  'google', 'acceptance-model', 'cancel request', '[]'::jsonb
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e4', '01900000-0000-7000-8000-0000000090f9',
  'queued', 'running', 'run.started', 'paradox.chat', 'execution.started.v1', repeat('9', 64), 1,
  null, '{}', '{"outputBytes":0}'::jsonb, null, null, null, null
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000090b1', '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090e4', '01900000-0000-7000-8000-0000000090fa',
  'running', 'cancelled', 'run.cancelled', 'paradox.chat', 'execution.cancelled.v1', repeat('a', 64), 1,
  null, '{}', '{"outputBytes":7}'::jsonb, null, 'partial', null, null
);

do $assertions$
begin
  if has_function_privilege('anon', 'public.chat_execution_messages(uuid,uuid,uuid,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.chat_execution_messages(uuid,uuid,uuid,integer)', 'execute')
  then
    raise exception 'browser roles can invoke server-only execution context';
  end if;

  if (select count(*) from public.messages where id = '01900000-0000-7000-8000-0000000090d4'
    and status = 'completed' and content = 'durable answer' and completed_at is not null) <> 1
  then raise exception 'successful output was not persisted'; end if;

  if (select count(*) from public.messages where id = '01900000-0000-7000-8000-0000000090d6'
    and status = 'failed' and content = 'partial' and error_code = 'CHAT_STREAM_FAILED') <> 1
  then raise exception 'failed partial output was not persisted'; end if;

  if (select count(*) from public.messages where id = '01900000-0000-7000-8000-0000000090d8'
    and status = 'cancelled' and content = 'partial' and error_code is null) <> 1
  then raise exception 'cancelled partial output was not persisted'; end if;

  if (select count(*) from public.generation_runs where id in (
    '01900000-0000-7000-8000-0000000090e2',
    '01900000-0000-7000-8000-0000000090e3',
    '01900000-0000-7000-8000-0000000090e4'
  ) and terminal_at is not null) <> 3
  then raise exception 'terminal run states were not persisted'; end if;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'authoritative request-bounded context',
    'streaming placeholders excluded',
    'non-initiator and cross-tenant reads denied',
    'browser execution denied',
    'success output persisted',
    'failure partial output persisted',
    'cancellation partial output persisted'
  )
) as chat_execution_lifecycle_acceptance;

rollback;
