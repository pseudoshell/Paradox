begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values (
  '10000000-0000-4000-8000-0000000000b1',
  'authenticated',
  'authenticated',
  'wormhole-bootstrap@example.invalid',
  now(),
  now()
);

do $privileges$
begin
  if has_function_privilege(
    'anon',
    'public.bootstrap_personal_workspace(uuid,uuid,uuid)',
    'execute'
  ) then
    raise exception 'anonymous bootstrap execution is unexpectedly permitted';
  end if;

  if has_function_privilege(
    'authenticated',
    'public.bootstrap_personal_workspace(uuid,uuid,uuid)',
    'execute'
  ) then
    raise exception 'authenticated bootstrap execution is unexpectedly permitted';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.bootstrap_personal_workspace(uuid,uuid,uuid)',
    'execute'
  ) then
    raise exception 'service role bootstrap execution is missing';
  end if;
end
$privileges$;

set local role service_role;

do $bootstrap$
declare
  first_result record;
  repeated_result record;
  revoked_result record;
begin
  select * into strict first_result
  from public.bootstrap_personal_workspace(
    '10000000-0000-4000-8000-0000000000b1',
    '018f0000-0000-7000-8000-0000000000b1',
    '018f0000-0000-7000-8000-0000000000c1'
  );

  if first_result.membership_role <> 'owner'
    or first_result.membership_status <> 'active' then
    raise exception 'initial bootstrap did not create an active owner';
  end if;

  select * into strict repeated_result
  from public.bootstrap_personal_workspace(
    '10000000-0000-4000-8000-0000000000b1',
    '018f0000-0000-7000-8000-0000000000b2',
    '018f0000-0000-7000-8000-0000000000c2'
  );

  if repeated_result.actor_id <> first_result.actor_id
    or repeated_result.workspace_id <> first_result.workspace_id then
    raise exception 'repeat bootstrap changed durable identity';
  end if;

  if (
    select count(*)
    from public.actors
    where auth_user_id = '10000000-0000-4000-8000-0000000000b1'
  ) <> 1 then
    raise exception 'bootstrap created duplicate actors';
  end if;

  if (
    select count(*)
    from public.workspaces
    where owner_actor_id = first_result.actor_id and kind = 'personal'
  ) <> 1 then
    raise exception 'bootstrap created duplicate personal workspaces';
  end if;

  insert into public.workspaces (id, owner_actor_id, kind, name)
  values (
    '018f0000-0000-7000-8000-0000000000d1',
    first_result.actor_id,
    'organization',
    'Future organization'
  );

  update public.memberships
  set status = 'revoked'
  where workspace_id = first_result.workspace_id
    and actor_id = first_result.actor_id;

  select * into strict revoked_result
  from public.bootstrap_personal_workspace(
    '10000000-0000-4000-8000-0000000000b1',
    '018f0000-0000-7000-8000-0000000000b3',
    '018f0000-0000-7000-8000-0000000000c3'
  );

  if revoked_result.membership_status <> 'revoked' then
    raise exception 'repeat bootstrap implicitly reactivated membership';
  end if;
end
$bootstrap$;

reset role;
select 'actor/workspace bootstrap acceptance passed' as result;
rollback;
