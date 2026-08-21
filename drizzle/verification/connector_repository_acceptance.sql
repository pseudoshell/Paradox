begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'wormhole-connector-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000f2', 'authenticated', 'authenticated', 'wormhole-connector-b@example.invalid', now(), now());

insert into public.connector_catalog (
  id, display_name, description, category, auth_type,
  default_endpoint_url, allowed_capabilities, default_scopes,
  enabled, config_version
) values
  ('w10-disabled-repository-fixture', 'Disabled test', 'Disabled acceptance connector.', 'testing', 'none',
    'https://disabled.example.invalid/mcp', '["tools"]', '[]', false, 1),
  ('w10-oauth-repository-fixture', 'OAuth fixture', 'OAuth acceptance connector.', 'development', 'oauth',
    'https://api.github.com/mcp', '["repos.read","repos.write"]', '["repo"]', true, 7),
  ('w10-public-repository-fixture', 'Public fixture', 'Credential-free acceptance connector.', 'search', 'none',
    'https://search.example.invalid/mcp', '["tools"]', '[]', true, 2);

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000f2',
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

do $privileges$
begin
  if has_table_privilege('anon', 'public.connector_catalog', 'select,insert,update,delete')
    or has_table_privilege('anon', 'public.connector_installations', 'select,insert,update,delete') then
    raise exception 'anonymous connector access is permitted';
  end if;
  if has_table_privilege('authenticated', 'public.connector_catalog', 'insert,update,delete')
    or has_table_privilege('authenticated', 'public.connector_installations', 'insert,update,delete') then
    raise exception 'browser connector mutation is permitted';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.connector_install(uuid,uuid,uuid,text,text,text,uuid,jsonb,jsonb)',
    'execute'
  ) then
    raise exception 'browser role can invoke connector installation';
  end if;
end
$privileges$;

create temporary table first_installation on commit drop as
select * from public.connector_install(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c1',
  '01900000-0000-7000-8000-000000009091', repeat('1', 64),
  'w10-oauth-repository-fixture', null, '["repos.read"]', '{"repositoryAccess":"selected"}'
);

create temporary table installation_retry on commit drop as
select * from public.connector_install(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c2',
  '01900000-0000-7000-8000-000000009091', repeat('1', 64),
  'w10-oauth-repository-fixture', null, '["repos.read"]', '{"repositoryAccess":"selected"}'
);

select * from public.connector_install(
  '01900000-0000-7000-8000-0000000090b1',
  '01900000-0000-7000-8000-0000000090a1',
  '01900000-0000-7000-8000-0000000090c3',
  '01900000-0000-7000-8000-000000009092', repeat('2', 64),
  'w10-public-repository-fixture', null, '["tools"]', '{}'
);

do $assertions$
declare
  row_count integer;
begin
  if (select id from first_installation) <> (select id from installation_retry) then
    raise exception 'idempotent connector retry created a new installation';
  end if;
  if not exists (
    select 1 from first_installation
    where status = 'pending'
      and auth_type = 'oauth'
      and endpoint_url = 'https://api.github.com/mcp'
      and catalog_config_version = 7
      and selected_capabilities = '["repos.read"]'::jsonb
  ) then
    raise exception 'connector catalog snapshot is incomplete';
  end if;
  select count(*) into row_count
  from public.connector_catalog_list(
    '01900000-0000-7000-8000-0000000090b1',
    '01900000-0000-7000-8000-0000000090a1', 'w10-disabled-repository-fixture', 10
  )
  where id in ('w10-oauth-repository-fixture', 'w10-public-repository-fixture');
  if row_count <> 2 then
    raise exception 'enabled connector catalog filter failed';
  end if;
  if (select id from public.connector_catalog_list(
    '01900000-0000-7000-8000-0000000090b1',
    '01900000-0000-7000-8000-0000000090a1', 'w10-oauth-repository-fixture', 10
  ) where id in ('w10-oauth-repository-fixture', 'w10-public-repository-fixture') limit 1)
    <> 'w10-public-repository-fixture' then
    raise exception 'connector catalog cursor is unstable';
  end if;
  select count(*) into row_count
  from public.connector_installation_list(
    '01900000-0000-7000-8000-0000000090b1',
    '01900000-0000-7000-8000-0000000090a1', 10, null, null
  );
  if row_count <> 2 then
    raise exception 'connector installation list is incomplete';
  end if;
  if not exists (
    select 1 from public.connector_installation_read(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a1',
      '01900000-0000-7000-8000-0000000090c1'
    )
  ) then
    raise exception 'connector installation read failed';
  end if;
end
$assertions$;

do $guards$
begin
  begin
    perform public.connector_install(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090c4',
      '01900000-0000-7000-8000-000000009093', repeat('3', 64),
      'w10-oauth-repository-fixture', null, '[]', '{}'
    );
    raise exception 'ordinary member installed a connector';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.connector_installation_read(
      '01900000-0000-7000-8000-0000000090b2',
      '01900000-0000-7000-8000-0000000090a2',
      '01900000-0000-7000-8000-0000000090c1'
    );
    raise exception 'cross-tenant connector read succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.connector_install(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a1',
      '01900000-0000-7000-8000-0000000090c5',
      '01900000-0000-7000-8000-000000009091', repeat('9', 64),
      'w10-oauth-repository-fixture', null, '["repos.read"]', '{}'
    );
    raise exception 'mismatched idempotent retry succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.connector_install(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a1',
      '01900000-0000-7000-8000-0000000090c6',
      '01900000-0000-7000-8000-000000009094', repeat('4', 64),
      'w10-oauth-repository-fixture', null, '[]', '{}'
    );
    raise exception 'duplicate active connector installation succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.connector_install(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a1',
      '01900000-0000-7000-8000-0000000090c7',
      '01900000-0000-7000-8000-000000009095', repeat('5', 64),
      'w10-disabled-repository-fixture', null, '[]', '{}'
    );
    raise exception 'disabled catalog connector installed';
  exception when no_data_found then null;
  end;
  begin
    perform public.connector_install(
      '01900000-0000-7000-8000-0000000090b1',
      '01900000-0000-7000-8000-0000000090a1',
      '01900000-0000-7000-8000-0000000090c8',
      '01900000-0000-7000-8000-000000009096', repeat('6', 64),
      'w10-oauth-repository-fixture', null, '["admin"]', '{}'
    );
    raise exception 'unapproved connector capability installed';
  exception when sqlstate 'P0004' then null;
  end;
end
$guards$;

-- The browser role can read only its tenant through RLS, never catalog-disabled rows.
set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = '40000000-0000-4000-8000-0000000000f1';

do $rls$
begin
  if (select count(*) from public.connector_installations) <> 2 then
    raise exception 'connector installation RLS rejected own tenant rows';
  end if;
  if exists (
    select 1 from public.connector_installations
    where workspace_id = '01900000-0000-7000-8000-0000000090b2'
  ) then
    raise exception 'connector installation RLS exposed another tenant';
  end if;
  if (
    select count(*) from public.connector_catalog
    where id in ('w10-oauth-repository-fixture', 'w10-public-repository-fixture')
  ) <> 2 then
    raise exception 'connector catalog RLS exposed disabled entries';
  end if;
end
$rls$;

rollback;
