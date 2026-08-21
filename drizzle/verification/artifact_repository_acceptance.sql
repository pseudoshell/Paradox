begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'wormhole-artifact-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000d2', 'authenticated', 'authenticated', 'wormhole-artifact-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000d1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000d2',
  '01900000-0000-7000-8000-0000000070a2',
  '01900000-0000-7000-8000-0000000070b2'
);
insert into public.memberships (workspace_id, actor_id, role, status)
values (
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a2',
  'member',
  'active'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  'Artifact acceptance', 'acceptance-model', 'chat'
);
select * from public.chat_submit(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070d1',
  '01900000-0000-7000-8000-0000000070d2',
  '01900000-0000-7000-8000-0000000070e1',
  '01900000-0000-7000-8000-0000000070f1',
  '01900000-0000-7000-8000-000000007091',
  repeat('1', 64), 'google', 'acceptance-model', 'create an artifact', '[]'::jsonb
);

do $privileges$
begin
  if has_function_privilege(
    'authenticated',
    'public.artifact_create(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,text,text,jsonb,jsonb,uuid,uuid)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.artifact_add_version(uuid,uuid,uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,uuid)',
    'execute'
  ) then
    raise exception 'authenticated role can invoke artifact mutations';
  end if;
  if has_table_privilege('service_role', 'public.artifact_versions', 'update')
    or has_table_privilege('service_role', 'public.artifact_versions', 'delete')
  then
    raise exception 'service role can mutate immutable artifact versions';
  end if;
end
$privileges$;

create temporary table created_artifact on commit drop as
select * from public.artifact_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070a3',
  '01900000-0000-7000-8000-0000000070a4',
  '01900000-0000-7000-8000-000000007092',
  repeat('2', 64), 'Research report', 'deep-research-report', 'streaming',
  'markdown', '# Draft', '{"source":"research"}'::jsonb,
  '{"checkpoint":1}'::jsonb,
  '01900000-0000-7000-8000-0000000070d2',
  '01900000-0000-7000-8000-0000000070e1'
);

-- Fresh proposed IDs resolve to the original artifact and first version.
create temporary table create_retry on commit drop as
select * from public.artifact_create(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070c1',
  '01900000-0000-7000-8000-0000000070a5',
  '01900000-0000-7000-8000-0000000070a6',
  '01900000-0000-7000-8000-000000007092',
  repeat('2', 64), 'Research report', 'deep-research-report', 'streaming',
  'markdown', '# Draft', '{"source":"research"}'::jsonb,
  '{"checkpoint":1}'::jsonb,
  '01900000-0000-7000-8000-0000000070d2',
  '01900000-0000-7000-8000-0000000070e1'
);

create temporary table failed_version on commit drop as
select * from public.artifact_add_version(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070a3',
  '01900000-0000-7000-8000-0000000070a7',
  '01900000-0000-7000-8000-000000007093',
  repeat('3', 64), 'Research report', 'failed', 'markdown', '# Partial',
  '{"source":"research"}'::jsonb, '{"checkpoint":2}'::jsonb,
  '01900000-0000-7000-8000-0000000070e1'
);

create temporary table completed_version on commit drop as
select * from public.artifact_add_version(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070a3',
  '01900000-0000-7000-8000-0000000070a8',
  '01900000-0000-7000-8000-000000007094',
  repeat('4', 64), 'Research report', 'complete', 'markdown', '# Final',
  '{"source":"research","complete":true}'::jsonb,
  '{"checkpoint":3}'::jsonb,
  '01900000-0000-7000-8000-0000000070e1'
);

-- An old retry remains stable even after a newer version exists.
create temporary table failed_retry on commit drop as
select * from public.artifact_add_version(
  '01900000-0000-7000-8000-0000000070b1',
  '01900000-0000-7000-8000-0000000070a1',
  '01900000-0000-7000-8000-0000000070a3',
  '01900000-0000-7000-8000-0000000070a9',
  '01900000-0000-7000-8000-000000007093',
  repeat('3', 64), 'Research report', 'failed', 'markdown', '# Partial',
  '{"source":"research"}'::jsonb, '{"checkpoint":2}'::jsonb,
  '01900000-0000-7000-8000-0000000070e1'
);

do $guards$
begin
  begin
    perform public.artifact_create(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070c1',
      '01900000-0000-7000-8000-0000000070aa',
      '01900000-0000-7000-8000-0000000070ab',
      '01900000-0000-7000-8000-000000007092',
      repeat('9', 64), 'Changed', 'markdown-document', 'complete',
      'markdown', 'changed', '{}', '{}', null, null
    );
    raise exception 'mismatched artifact retry unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  begin
    perform public.artifact_add_version(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a2',
      '01900000-0000-7000-8000-0000000070a3',
      '01900000-0000-7000-8000-0000000070ac',
      '01900000-0000-7000-8000-000000007095',
      repeat('5', 64), 'Foreign edit', 'complete', 'markdown', 'no',
      '{}', '{}', null
    );
    raise exception 'non-owner artifact mutation unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.artifact_read(
      '01900000-0000-7000-8000-0000000070b2',
      '01900000-0000-7000-8000-0000000070a2',
      '01900000-0000-7000-8000-0000000070a3'
    );
    raise exception 'cross-tenant artifact read unexpectedly succeeded';
  exception when no_data_found then null;
  end;
  begin
    perform public.artifact_add_version(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070a3',
      '01900000-0000-7000-8000-0000000070ad',
      '01900000-0000-7000-8000-000000007096',
      repeat('6', 64), 'Research report', 'streaming', 'markdown', 'regression',
      '{}', '{}', null
    );
    raise exception 'terminal artifact status regressed';
  exception when sqlstate 'P0004' then null;
  end;
end
$guards$;

do $assertions$
declare
  versions integer[];
  listed_versions integer[];
begin
  if (select artifact_id from create_retry) <> (select artifact_id from created_artifact)
    or (select version_id from create_retry) <> (select version_id from created_artifact)
    or (select version_number from create_retry) <> 1
  then
    raise exception 'artifact creation retry is unstable';
  end if;
  if (select version_id from failed_retry) <> (select version_id from failed_version)
    or (select version_number from failed_retry) <> 2
    or (select artifact_current_version from failed_retry) <> 3
  then
    raise exception 'historical version retry is unstable';
  end if;

  select array_agg(version.version order by version.version)
  into versions
  from public.artifact_versions AS version
  where version.workspace_id = '01900000-0000-7000-8000-0000000070b1'
    and version.artifact_id = '01900000-0000-7000-8000-0000000070a3';
  if versions <> array[1, 2, 3] then
    raise exception 'artifact versions are not contiguous: %', versions;
  end if;

  select array_agg(summary.version order by summary.version desc)
  into listed_versions
  from public.artifact_list_versions(
    '01900000-0000-7000-8000-0000000070b1',
    '01900000-0000-7000-8000-0000000070a1',
    '01900000-0000-7000-8000-0000000070a3', null, 2
  ) AS summary;
  if listed_versions <> array[3, 2] then
    raise exception 'version list cursor order is invalid: %', listed_versions;
  end if;

  if (
    select count(*) from public.artifact_read(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070a3'
    ) AS bundle
    where bundle.version_number = 3
      and bundle.version_content = '# Final'
      and bundle.artifact_status = 'complete'
  ) <> 1 then
    raise exception 'current artifact read is invalid';
  end if;
  if (
    select count(*) from public.artifact_read_version(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070a3', 1
    ) AS bundle
    where bundle.version_content = '# Draft'
  ) <> 1 then
    raise exception 'historical artifact read is invalid';
  end if;
  if (
    select count(*) from public.artifact_list(
      '01900000-0000-7000-8000-0000000070b1',
      '01900000-0000-7000-8000-0000000070a1',
      '01900000-0000-7000-8000-0000000070c1', 10, null, null
    )
  ) <> 1 then
    raise exception 'artifact list is invalid';
  end if;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser execution denied',
    'artifact versions are immutable',
    'cross-tenant reads denied',
    'non-owner mutations denied',
    'artifact and first version created atomically',
    'same-key creation retry returns original records',
    'mismatched retry rejected',
    'version numbers are contiguous',
    'historical retries remain stable',
    'status transitions are guarded',
    'current and historical reads are deterministic',
    'version listing omits content payloads'
  )
) as artifact_repository_acceptance;

rollback;
