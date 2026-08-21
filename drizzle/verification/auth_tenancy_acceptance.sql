begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  (
    '20000000-0000-4000-8000-0000000000a1',
    'authenticated',
    'authenticated',
    'wormhole-w03-a@example.invalid',
    now(),
    now()
  ),
  (
    '20000000-0000-4000-8000-0000000000b1',
    'authenticated',
    'authenticated',
    'wormhole-w03-b@example.invalid',
    now(),
    now()
  );

set local role service_role;

select *
from public.bootstrap_personal_workspace(
  '20000000-0000-4000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000000a2'
);

select *
from public.bootstrap_personal_workspace(
  '20000000-0000-4000-8000-0000000000b1',
  '01900000-0000-7000-8000-0000000000b1',
  '01900000-0000-7000-8000-0000000000b2'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '20000000-0000-4000-8000-0000000000a1',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"20000000-0000-4000-8000-0000000000a1","role":"authenticated","is_anonymous":false}',
  true
);

do $isolation$
begin
  if (select count(*) from public.actors) <> 1 then
    raise exception 'identity isolation failed';
  end if;

  if (select count(*) from public.workspaces) <> 1 then
    raise exception 'workspace isolation failed';
  end if;

  if exists (
    select 1
    from public.workspaces
    where id = '01900000-0000-7000-8000-0000000000b2'
  ) then
    raise exception 'cross-tenant workspace leaked';
  end if;

  if private.is_workspace_member(
    '01900000-0000-7000-8000-0000000000b2'
  ) then
    raise exception 'cross-tenant membership accepted';
  end if;
end
$isolation$;

reset role;
set local role service_role;

update public.memberships
set status = 'revoked'
where workspace_id = '01900000-0000-7000-8000-0000000000a2'
  and actor_id = '01900000-0000-7000-8000-0000000000a1';

reset role;
set local role authenticated;

do $revocation$
begin
  if exists (
    select 1
    from public.workspaces
    where id = '01900000-0000-7000-8000-0000000000a2'
  ) then
    raise exception 'revoked membership retained access';
  end if;

  if private.is_workspace_member(
    '01900000-0000-7000-8000-0000000000a2'
  ) then
    raise exception 'revoked membership still active';
  end if;
end
$revocation$;

reset role;
set local role service_role;

do $repeat_bootstrap$
declare
  bootstrap_result record;
begin
  select *
  into strict bootstrap_result
  from public.bootstrap_personal_workspace(
    '20000000-0000-4000-8000-0000000000a1',
    '01900000-0000-7000-8000-0000000000a3',
    '01900000-0000-7000-8000-0000000000a4'
  );

  if bootstrap_result.actor_id <>
      '01900000-0000-7000-8000-0000000000a1'
    or bootstrap_result.workspace_id <>
      '01900000-0000-7000-8000-0000000000a2'
    or bootstrap_result.membership_status <> 'revoked'
  then
    raise exception 'repeat bootstrap changed or reactivated identity';
  end if;
end
$repeat_bootstrap$;

reset role;

select jsonb_build_object(
  'status',
  'passed',
  'assertions',
  jsonb_build_array(
    'identity isolated',
    'cross-tenant workspace denied',
    'revocation immediate',
    'repeat bootstrap idempotent and fail-closed'
  )
) as w03_acceptance;

rollback;
