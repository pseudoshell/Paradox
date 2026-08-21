begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'wormhole-worker-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000e2', 'authenticated', 'authenticated', 'wormhole-worker-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000e1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000e2',
  '01900000-0000-7000-8000-0000000070a2',
  '01900000-0000-7000-8000-0000000070b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  'Research worker acceptance', 'acceptance-model', 'research'
);

insert into public.generation_runs (
  id, workspace_id, chat_id, initiated_by_actor_id, operation_type,
  status, idempotency_key, request_hash, attempt
)
values (
  '01900000-0000-7000-8000-0000000070d1',
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070a1',
  'research', 'queued', 'worker-claim-acceptance', repeat('a', 64), 1
);

create temporary table first_claim on commit drop as
select * from public.research_claim_workflow(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070d1',
  1,
  'run_acceptance_001'
);
create temporary table replayed_claim on commit drop as
select * from public.research_claim_workflow(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070d1',
  1,
  'run_acceptance_001'
);

do $acceptance$
begin
  if not exists (
    select 1 from first_claim
    where workflow_execution_id = 'run_acceptance_001' and status = 'queued'
  ) or not exists (
    select 1 from replayed_claim
    where workflow_execution_id = 'run_acceptance_001' and status = 'queued'
  ) then
    raise exception 'workflow claim was not persisted or replay-safe';
  end if;

  if has_function_privilege(
    'anon',
    'public.research_claim_workflow(uuid,uuid,uuid,integer,text)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.research_claim_workflow(uuid,uuid,uuid,integer,text)',
    'execute'
  ) or not has_function_privilege(
    'service_role',
    'public.research_claim_workflow(uuid,uuid,uuid,integer,text)',
    'execute'
  ) then
    raise exception 'workflow claim privileges are unsafe';
  end if;

  begin
    perform public.research_claim_workflow(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070d1',
      null,
      'run_null_attempt'
    );
    raise exception 'null attempt workflow claim unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.research_claim_workflow(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070d1',
      1,
      'run_conflicting_claim'
    );
    raise exception 'conflicting workflow claim unexpectedly succeeded';
  exception when unique_violation then null;
  end;

  begin
    perform public.research_claim_workflow(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a2',
      '01900000-0000-7000-8000-0000000070d1',
      1,
      'run_cross_actor'
    );
    raise exception 'cross-actor workflow claim unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.research_claim_workflow(
      '01900000-0000-7000-8000-0000000070b2',
      '01900000-0000-7000-8000-0000000070a2',
      '01900000-0000-7000-8000-0000000070d1',
      1,
      'run_cross_tenant'
    );
    raise exception 'cross-tenant workflow claim unexpectedly succeeded';
  exception when no_data_found then null;
  end;
end
$acceptance$;

rollback;
