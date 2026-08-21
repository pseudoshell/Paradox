begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'wormhole-run-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated', 'wormhole-run-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000c1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000c2',
  '01900000-0000-7000-8000-0000000050a2',
  '01900000-0000-7000-8000-0000000050b2'
);
insert into public.memberships (workspace_id, actor_id, role, status)
values (
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a2',
  'member',
  'active'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050c1',
  'Run acceptance', 'acceptance-model', 'chat'
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050c1',
  '01900000-0000-7000-8000-0000000050d1',
  '01900000-0000-7000-8000-0000000050d2',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f1',
  '01900000-0000-7000-8000-000000005091',
  repeat('1', 64), 'google', 'acceptance-model', 'hello', '[]'::jsonb
);

do $privileges$
begin
  if has_function_privilege('authenticated', 'public.run_append_event(uuid,uuid,uuid,uuid,text,text,text,integer,uuid,jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.run_transition(uuid,uuid,uuid,uuid,text,text,text,text,text,text,integer,uuid,jsonb,jsonb,jsonb,text,text,text)', 'execute')
  then
    raise exception 'authenticated role can invoke run mutation functions';
  end if;
  if has_table_privilege('service_role', 'public.run_events', 'update')
    or has_table_privilege('service_role', 'public.run_events', 'delete')
  then
    raise exception 'service role can mutate or delete append-only events';
  end if;
end
$privileges$;

create temporary table start_receipt on commit drop as
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f2',
  'queued', 'running', 'run.started', 'paradox.chat', 'start-1',
  repeat('a', 64), 1, null, '{"worker":"acceptance"}'::jsonb,
  '{"phase":"model"}'::jsonb, null, null, null, null
);
create temporary table start_retry on commit drop as
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f3',
  'queued', 'running', 'run.started', 'paradox.chat', 'start-1',
  repeat('a', 64), 1, null, '{"worker":"acceptance"}'::jsonb,
  '{"phase":"model"}'::jsonb, null, null, null, null
);

select * from public.run_append_event(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f4',
  'content.delta', 'paradox.chat', 'delta-1', 1, null,
  '{"delta":"partial"}'::jsonb
);
-- Fresh event IDs resolve to the original producer event.
select * from public.run_append_event(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f5',
  'content.delta', 'paradox.chat', 'delta-1', 1, null,
  '{"delta":"partial"}'::jsonb
);

select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f6',
  'running', 'waiting', 'run.waiting', 'paradox.chat', 'waiting-1',
  repeat('b', 64), 1, null, '{"reason":"retry"}'::jsonb,
  '{"phase":"waiting"}'::jsonb, null, 'partial', null, null
);
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f7',
  'waiting', 'running', 'run.started', 'paradox.chat', 'resume-1',
  repeat('c', 64), 2, null, '{"resumed":true}'::jsonb,
  '{"phase":"model"}'::jsonb, null, null, null, null
);
select * from public.run_append_event(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f8',
  'content.delta', 'paradox.chat', 'delta-2', 2, null,
  '{"delta":" answer"}'::jsonb
);
create temporary table terminal_receipt on commit drop as
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050f9',
  'running', 'succeeded', 'run.succeeded', 'paradox.chat', 'complete-1',
  repeat('d', 64), 2, null, '{"finishReason":"stop"}'::jsonb,
  '{"phase":"complete"}'::jsonb, '{"outputTokens":2}'::jsonb,
  'partial answer', null, null
);
create temporary table terminal_retry on commit drop as
select * from public.run_transition(
  '01900000-0000-7000-8000-0000000050b1',
  '01900000-0000-7000-8000-0000000050a1',
  '01900000-0000-7000-8000-0000000050e1',
  '01900000-0000-7000-8000-0000000050fa',
  'running', 'succeeded', 'run.succeeded', 'paradox.chat', 'complete-1',
  repeat('d', 64), 2, null, '{"finishReason":"stop"}'::jsonb,
  '{"phase":"complete"}'::jsonb, '{"outputTokens":2}'::jsonb,
  'partial answer', null, null
);

do $guards$
begin
  begin
    perform public.run_transition(
      '01900000-0000-7000-8000-0000000050b1',
      '01900000-0000-7000-8000-0000000050a1',
      '01900000-0000-7000-8000-0000000050e1',
      '01900000-0000-7000-8000-0000000050fb',
      'queued', 'running', 'run.started', 'paradox.chat', 'start-1',
      repeat('e', 64), 1, null, '{"worker":"changed"}'::jsonb,
      null, null, null, null, null
    );
    raise exception 'mismatched transition retry unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.run_append_event(
      '01900000-0000-7000-8000-0000000050b1',
      '01900000-0000-7000-8000-0000000050a1',
      '01900000-0000-7000-8000-0000000050e1',
      '01900000-0000-7000-8000-0000000050fc',
      'content.delta', 'paradox.chat', 'late-delta', 2, null,
      '{"delta":"late"}'::jsonb
    );
    raise exception 'terminal run accepted a new event';
  exception when sqlstate 'P0004' then null;
  end;
  begin
    perform public.run_transition(
      '01900000-0000-7000-8000-0000000050b1',
      '01900000-0000-7000-8000-0000000050a2',
      '01900000-0000-7000-8000-0000000050e1',
      '01900000-0000-7000-8000-0000000050fd',
      'succeeded', 'failed', 'run.failed', 'paradox.chat', 'foreign-1',
      repeat('f', 64), 2, null, '{}', null, null, null, 'FORBIDDEN', 'no'
    );
    raise exception 'non-initiator mutated a run';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.run_read(
      '01900000-0000-7000-8000-0000000050b2',
      '01900000-0000-7000-8000-0000000050a2',
      '01900000-0000-7000-8000-0000000050e1'
    );
    raise exception 'cross-tenant run read unexpectedly succeeded';
  exception when no_data_found then null;
  end;
end
$guards$;

do $assertions$
declare
  sequences bigint[];
  replay_sequences bigint[];
begin
  if (select count(*) from start_receipt) <> 1
    or (select replayed from start_receipt)
    or (select event_sequence from start_receipt) <> 2
    or not (select replayed from start_retry)
    or (select event_id from start_retry) <> (select event_id from start_receipt)
  then
    raise exception 'start transition retry receipt is invalid';
  end if;
  if (select count(*) from terminal_receipt) <> 1
    or (select replayed from terminal_receipt)
    or not (select replayed from terminal_retry)
    or (select event_id from terminal_retry) <> (select event_id from terminal_receipt)
  then
    raise exception 'terminal transition retry receipt is invalid';
  end if;

  select array_agg(event.sequence order by event.sequence)
  into sequences
  from public.run_events AS event
  where event.workspace_id = '01900000-0000-7000-8000-0000000050b1'
    and event.run_id = '01900000-0000-7000-8000-0000000050e1';
  if sequences <> array[1, 2, 3, 4, 5, 6, 7]::bigint[] then
    raise exception 'event sequence is not contiguous: %', sequences;
  end if;

  select array_agg(event.sequence order by event.sequence)
  into replay_sequences
  from public.run_list_events(
    '01900000-0000-7000-8000-0000000050b1',
    '01900000-0000-7000-8000-0000000050a1',
    '01900000-0000-7000-8000-0000000050e1', 3, 10
  ) AS event;
  if replay_sequences <> array[4, 5, 6, 7]::bigint[] then
    raise exception 'replay cursor is invalid: %', replay_sequences;
  end if;

  if (
    select count(*) from public.generation_runs AS run
    where run.id = '01900000-0000-7000-8000-0000000050e1'
      and run.status = 'succeeded'
      and run.attempt = 2
      and run.next_event_sequence = 8
      and run.started_at is not null
      and run.terminal_at is not null
      and run.usage = '{"outputTokens":2}'::jsonb
  ) <> 1 then
    raise exception 'terminal run state is invalid';
  end if;
  if (
    select count(*) from public.messages AS message
    where message.id = '01900000-0000-7000-8000-0000000050d2'
      and message.status = 'completed'
      and message.content = 'partial answer'
      and message.completed_at is not null
  ) <> 1 then
    raise exception 'output message terminal state is invalid';
  end if;
  if (select count(*) from public.run_events where command_hash is not null) <> 4 then
    raise exception 'transition fingerprints were not persisted';
  end if;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser mutations denied',
    'event ledger update and delete revoked',
    'cross-tenant reads denied',
    'non-initiator mutations denied',
    'monotonic sequences allocated atomically',
    'producer event retries are idempotent',
    'transition fingerprints reject mismatches',
    'replay cursor is deterministic',
    'attempt progression is guarded',
    'run and output message transition together',
    'terminal transition retry remains stable',
    'terminal state rejects new events'
  )
) as run_event_repository_acceptance;

rollback;
