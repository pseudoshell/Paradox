begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-000000000101', 'authenticated', 'authenticated', 'wormhole-checkpoint-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-000000000102', 'authenticated', 'authenticated', 'wormhole-checkpoint-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-000000000101',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-000000000102',
  '01900000-0000-7000-8000-0000000091a2',
  '01900000-0000-7000-8000-0000000091b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1',
  'Research checkpoint acceptance', 'gemini-2.5-flash', 'research'
);

insert into public.generation_runs (
  id, workspace_id, chat_id, initiated_by_actor_id, operation_type,
  status, idempotency_key, request_hash, attempt, next_event_sequence
) values (
  '01900000-0000-7000-8000-0000000091d1',
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091c1',
  '01900000-0000-7000-8000-0000000091a1',
  'research', 'running', 'research-checkpoint-acceptance', repeat('c', 64), 1, 1
);

create temporary table checkpoint_result on commit drop as
select * from public.research_checkpoint(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091d1',
  '01900000-0000-7000-8000-0000000091e2', 1,
  'research:checkpoint:planned', repeat('e', 64),
  '{"phase":"planning_complete"}'::jsonb,
  '{"version":1,"phase":"planned","plan":{"queries":["topic"]},"output":"<plan />","deltaOrdinal":1}'::jsonb
);

-- Exact replay must be idempotent and must not allocate another event.
select * from public.research_checkpoint(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091d1',
  '01900000-0000-7000-8000-0000000091e3', 1,
  'research:checkpoint:planned', repeat('e', 64),
  '{"phase":"planning_complete"}'::jsonb,
  '{"version":1,"phase":"planned","plan":{"queries":["topic"]},"output":"<plan />","deltaOrdinal":1}'::jsonb
);

do $acceptance$
begin
  if not exists (
    select 1 from checkpoint_result
    where checkpoint->>'phase' = 'planned' and next_event_sequence = 2
  ) or (
    select count(*) from public.run_events
    where run_id = '01900000-0000-7000-8000-0000000091d1'
      and producer_event_id = 'research:checkpoint:planned'
  ) <> 1 then
    raise exception 'research checkpoint was not persisted idempotently';
  end if;

  if has_function_privilege(
    'anon',
    'public.research_checkpoint(uuid,uuid,uuid,uuid,integer,text,text,jsonb,jsonb)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.research_checkpoint(uuid,uuid,uuid,uuid,integer,text,text,jsonb,jsonb)',
    'execute'
  ) or not has_function_privilege(
    'service_role',
    'public.research_checkpoint(uuid,uuid,uuid,uuid,integer,text,text,jsonb,jsonb)',
    'execute'
  ) then
    raise exception 'research checkpoint privileges are unsafe';
  end if;

  begin
    perform public.research_checkpoint(
      '01900000-0000-7000-8000-0000000091b2',
      '01900000-0000-7000-8000-0000000091a2',
      '01900000-0000-7000-8000-0000000091d1',
      '01900000-0000-7000-8000-0000000091e4', 1,
      'research:checkpoint:cross-tenant', repeat('f', 64),
      '{"phase":"research_complete"}'::jsonb,
      '{"version":1,"phase":"researched","plan":{},"execution":{},"output":"","deltaOrdinal":2}'::jsonb
    );
    raise exception 'cross-tenant checkpoint unexpectedly succeeded';
  exception when no_data_found then null;
  end;

  begin
    perform public.research_checkpoint(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a1',
      '01900000-0000-7000-8000-0000000091d1',
      '01900000-0000-7000-8000-0000000091e5', 1,
      'research:checkpoint:invalid', repeat('1', 64),
      '{"phase":"planning_complete"}'::jsonb,
      '{"version":1,"phase":"planned","plan":{},"output":""}'::jsonb
    );
    raise exception 'malformed checkpoint unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.research_checkpoint(
      '01900000-0000-7000-8000-0000000091b1',
      '01900000-0000-7000-8000-0000000091a1',
      '01900000-0000-7000-8000-0000000091d1',
      '01900000-0000-7000-8000-0000000091e6', 1,
      'research:checkpoint:planned', repeat('2', 64),
      '{"phase":"changed"}'::jsonb,
      '{"version":1,"phase":"planned","plan":{},"output":"","deltaOrdinal":1}'::jsonb
    );
    raise exception 'conflicting checkpoint command unexpectedly succeeded';
  exception when unique_violation then null;
  end;
end
$acceptance$;

rollback;
