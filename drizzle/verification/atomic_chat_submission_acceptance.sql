begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'wormhole-submit-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'wormhole-submit-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000b1',
  '01900000-0000-7000-8000-0000000030a1',
  '01900000-0000-7000-8000-0000000030b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000b2',
  '01900000-0000-7000-8000-0000000030a2',
  '01900000-0000-7000-8000-0000000030b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000030b1',
  '01900000-0000-7000-8000-0000000030a1',
  '01900000-0000-7000-8000-0000000030c1',
  'Atomic submission',
  'acceptance-model',
  'chat'
);

do $browser_denial$
begin
  if has_function_privilege(
    'authenticated',
    'public.chat_submit(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,jsonb)',
    'execute'
  ) then
    raise exception 'authenticated role can invoke chat submission';
  end if;
end
$browser_denial$;

create temporary table first_receipt on commit drop as
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000030b1',
  '01900000-0000-7000-8000-0000000030a1',
  '01900000-0000-7000-8000-0000000030c1',
  '01900000-0000-7000-8000-0000000030d1',
  '01900000-0000-7000-8000-0000000030d2',
  '01900000-0000-7000-8000-0000000030e1',
  '01900000-0000-7000-8000-0000000030f1',
  '01900000-0000-7000-8000-000000003091',
  repeat('a', 64),
  'google',
  'acceptance-model',
  'hello',
  '[{"kind":"image","storagePath":"pending/example.png"}]'::jsonb
);

-- Retry semantics remain stable after execution has already advanced.
update public.generation_runs
set status = 'running', started_at = now()
where id = '01900000-0000-7000-8000-0000000030e1';
update public.messages
set content = 'partial output'
where id = '01900000-0000-7000-8000-0000000030d2';

-- A retry supplies fresh proposed IDs but resolves to the original transaction.
create temporary table retry_receipt on commit drop as
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000030b1',
  '01900000-0000-7000-8000-0000000030a1',
  '01900000-0000-7000-8000-0000000030c1',
  '01900000-0000-7000-8000-0000000030d3',
  '01900000-0000-7000-8000-0000000030d4',
  '01900000-0000-7000-8000-0000000030e2',
  '01900000-0000-7000-8000-0000000030f2',
  '01900000-0000-7000-8000-000000003091',
  repeat('a', 64),
  'google',
  'acceptance-model',
  'hello',
  '[{"kind":"image","storagePath":"pending/example.png"}]'::jsonb
);

do $conflict_and_isolation$
begin
  begin
    perform public.chat_submit(
      '01900000-0000-7000-8000-0000000030b1',
      '01900000-0000-7000-8000-0000000030a1',
      '01900000-0000-7000-8000-0000000030c1',
      '01900000-0000-7000-8000-0000000030d3',
      '01900000-0000-7000-8000-0000000030d4',
      '01900000-0000-7000-8000-0000000030e2',
      '01900000-0000-7000-8000-0000000030f2',
      '01900000-0000-7000-8000-000000003091',
      repeat('b', 64), 'google', 'acceptance-model', 'changed', '[]'::jsonb
    );
    raise exception 'mismatched idempotency retry unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  begin
    perform public.chat_submit(
      '01900000-0000-7000-8000-0000000030b2',
      '01900000-0000-7000-8000-0000000030a2',
      '01900000-0000-7000-8000-0000000030c1',
      '01900000-0000-7000-8000-0000000030d3',
      '01900000-0000-7000-8000-0000000030d4',
      '01900000-0000-7000-8000-0000000030e2',
      '01900000-0000-7000-8000-0000000030f2',
      '01900000-0000-7000-8000-000000003092',
      repeat('b', 64), 'google', 'acceptance-model', 'cross tenant', '[]'::jsonb
    );
    raise exception 'cross-tenant submission unexpectedly succeeded';
  exception when no_data_found then null;
  end;
end
$conflict_and_isolation$;

-- Force the final event insert to fail and prove all earlier writes roll back.
do $atomic_failure$
begin
  begin
    perform public.chat_submit(
      '01900000-0000-7000-8000-0000000030b1',
      '01900000-0000-7000-8000-0000000030a1',
      '01900000-0000-7000-8000-0000000030c1',
      '01900000-0000-7000-8000-0000000030d5',
      '01900000-0000-7000-8000-0000000030d6',
      '01900000-0000-7000-8000-0000000030e3',
      '01900000-0000-7000-8000-0000000030f1',
      '01900000-0000-7000-8000-000000003092',
      repeat('b', 64), 'google', 'acceptance-model', 'must roll back', '[]'::jsonb
    );
    raise exception 'event collision unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  if exists (
    select 1 from public.generation_runs
    where workspace_id = '01900000-0000-7000-8000-0000000030b1'
      and idempotency_key = '01900000-0000-7000-8000-000000003092'
  ) or exists (
    select 1 from public.messages
    where id in (
      '01900000-0000-7000-8000-0000000030d5',
      '01900000-0000-7000-8000-0000000030d6'
    )
  ) then
    raise exception 'failed submission left partial durable state';
  end if;
end
$atomic_failure$;

do $assertions$
declare
  message_positions bigint[];
begin
  if (select count(*) from first_receipt) <> 1
    or (select replayed from first_receipt) then
    raise exception 'initial receipt is invalid';
  end if;
  if (select count(*) from retry_receipt) <> 1
    or not (select replayed from retry_receipt)
    or (select run_status from retry_receipt) <> 'running'
    or (select run_id from retry_receipt) <> (select run_id from first_receipt)
    or (select request_message_id from retry_receipt) <> (select request_message_id from first_receipt)
    or (select output_message_id from retry_receipt) <> (select output_message_id from first_receipt)
  then
    raise exception 'idempotent retry did not resolve the original transaction';
  end if;

  select array_agg(message.position order by message.position)
  into message_positions
  from public.messages AS message
  where message.workspace_id = '01900000-0000-7000-8000-0000000030b1'
    and message.chat_id = '01900000-0000-7000-8000-0000000030c1';
  if message_positions <> array[0, 1]::bigint[] then
    raise exception 'submission positions are invalid: %', message_positions;
  end if;
  if (
    select count(*) from public.generation_runs AS run
    where run.id = '01900000-0000-7000-8000-0000000030e1'
      and run.request_message_id = '01900000-0000-7000-8000-0000000030d1'
      and run.output_message_id = '01900000-0000-7000-8000-0000000030d2'
      and run.status = 'running'
      and run.next_event_sequence = 2
  ) <> 1 then
    raise exception 'generation run links or replay cursor are invalid';
  end if;
  if (
    select count(*) from public.run_events AS event
    where event.run_id = '01900000-0000-7000-8000-0000000030e1'
      and event.sequence = 1
      and event.type = 'run.queued'
      and event.producer = 'paradox.chat'
  ) <> 1 then
    raise exception 'initial replay event is invalid';
  end if;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser execution denied',
    'active membership required',
    'cross-tenant submission denied',
    'two message positions allocated atomically',
    'run linked to both messages',
    'initial replay event recorded',
    'same-key retry returns original receipt',
    'mismatched retry rejected',
    'late failure leaves no partial state'
  )
) as atomic_chat_submission_acceptance;

rollback;
