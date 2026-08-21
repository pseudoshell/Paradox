begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'wormhole-a@example.invalid', now(), now()),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'wormhole-b@example.invalid', now(), now());

insert into public.actors (id, auth_user_id, display_name)
values
  ('018f0000-0000-7000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Wormhole A'),
  ('018f0000-0000-7000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Wormhole B');

insert into public.workspaces (id, owner_actor_id, name)
values
  ('018f0000-0000-7000-8000-000000000011', '018f0000-0000-7000-8000-000000000001', 'Wormhole A'),
  ('018f0000-0000-7000-8000-000000000012', '018f0000-0000-7000-8000-000000000002', 'Wormhole B');

insert into public.memberships (workspace_id, actor_id, role)
values
  ('018f0000-0000-7000-8000-000000000011', '018f0000-0000-7000-8000-000000000001', 'owner'),
  ('018f0000-0000-7000-8000-000000000012', '018f0000-0000-7000-8000-000000000002', 'owner');

insert into public.chats (id, workspace_id, created_by_actor_id, model_id)
values
  ('018f0000-0000-7000-8000-000000000021', '018f0000-0000-7000-8000-000000000011', '018f0000-0000-7000-8000-000000000001', 'test-model'),
  ('018f0000-0000-7000-8000-000000000022', '018f0000-0000-7000-8000-000000000012', '018f0000-0000-7000-8000-000000000002', 'test-model');

insert into public.messages (
  id, workspace_id, chat_id, author_actor_id, position, role, content
)
values (
  '018f0000-0000-7000-8000-000000000031',
  '018f0000-0000-7000-8000-000000000011',
  '018f0000-0000-7000-8000-000000000021',
  '018f0000-0000-7000-8000-000000000001',
  0,
  'user',
  'acceptance fixture'
);

insert into public.generation_runs (
  id,
  workspace_id,
  chat_id,
  initiated_by_actor_id,
  request_message_id,
  operation_type,
  idempotency_key,
  request_hash
)
values (
  '018f0000-0000-7000-8000-000000000041',
  '018f0000-0000-7000-8000-000000000011',
  '018f0000-0000-7000-8000-000000000021',
  '018f0000-0000-7000-8000-000000000001',
  '018f0000-0000-7000-8000-000000000031',
  'chat',
  'foundation-acceptance',
  'sha256:test'
);

insert into public.run_events (
  id, workspace_id, run_id, sequence, type, producer, producer_event_id
)
values (
  '018f0000-0000-7000-8000-000000000051',
  '018f0000-0000-7000-8000-000000000011',
  '018f0000-0000-7000-8000-000000000041',
  1,
  'run.accepted',
  'foundation-test',
  'producer-event-1'
);

do $assert_privileges$
begin
  if has_table_privilege('anon', 'public.chats', 'select') then
    raise exception 'anonymous table access is unexpectedly permitted';
  end if;

  if has_table_privilege('authenticated', 'public.chats', 'insert') then
    raise exception 'authenticated direct writes are unexpectedly permitted';
  end if;
end
$assert_privileges$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

do $assert_rls$
begin
  if (select count(*) from public.actors) <> 1 then
    raise exception 'actor RLS did not return exactly the authenticated actor';
  end if;

  if (select count(*) from public.workspaces) <> 1 then
    raise exception 'workspace RLS leaked or hid tenant data';
  end if;

  if (select count(*) from public.chats) <> 1 then
    raise exception 'chat RLS leaked or hid tenant data';
  end if;

  if exists (
    select 1
    from public.chats
    where workspace_id = '018f0000-0000-7000-8000-000000000012'
  ) then
    raise exception 'cross-workspace chat read passed RLS';
  end if;
end
$assert_rls$;

reset role;

do $assert_constraints$
begin
  begin
    insert into public.messages (
      id, workspace_id, chat_id, position, role
    )
    values (
      '018f0000-0000-7000-8000-000000000032',
      '018f0000-0000-7000-8000-000000000011',
      '018f0000-0000-7000-8000-000000000022',
      1,
      'assistant'
    );
    raise exception 'cross-workspace foreign reference was accepted';
  exception
    when foreign_key_violation then null;
  end;

  begin
    insert into public.generation_runs (
      id,
      workspace_id,
      chat_id,
      initiated_by_actor_id,
      operation_type,
      idempotency_key,
      request_hash
    )
    values (
      '018f0000-0000-7000-8000-000000000042',
      '018f0000-0000-7000-8000-000000000011',
      '018f0000-0000-7000-8000-000000000021',
      '018f0000-0000-7000-8000-000000000001',
      'chat',
      'foundation-acceptance',
      'sha256:different'
    );
    raise exception 'duplicate idempotency scope was accepted';
  exception
    when unique_violation then null;
  end;

  begin
    insert into public.run_events (
      id, workspace_id, run_id, sequence, type, producer
    )
    values (
      '018f0000-0000-7000-8000-000000000052',
      '018f0000-0000-7000-8000-000000000011',
      '018f0000-0000-7000-8000-000000000041',
      1,
      'run.started',
      'foundation-test'
    );
    raise exception 'duplicate run sequence was accepted';
  exception
    when unique_violation then null;
  end;

  begin
    insert into public.run_events (
      id, workspace_id, run_id, sequence, type, producer, producer_event_id
    )
    values (
      '018f0000-0000-7000-8000-000000000053',
      '018f0000-0000-7000-8000-000000000011',
      '018f0000-0000-7000-8000-000000000041',
      2,
      'run.started',
      'foundation-test',
      'producer-event-1'
    );
    raise exception 'duplicate producer event was accepted';
  exception
    when unique_violation then null;
  end;

  begin
    insert into public.run_events (
      id, workspace_id, run_id, sequence, type, producer, payload
    )
    values (
      '018f0000-0000-7000-8000-000000000054',
      '018f0000-0000-7000-8000-000000000011',
      '018f0000-0000-7000-8000-000000000041',
      2,
      'message.checkpoint',
      'foundation-test',
      jsonb_build_object('content', repeat('x', 32768))
    );
    raise exception 'oversized run event payload was accepted';
  exception
    when check_violation then null;
  end;
end
$assert_constraints$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'anonymous privileges denied',
    'authenticated writes denied',
    'tenant reads isolated by RLS',
    'cross-tenant references rejected',
    'idempotency duplicates rejected',
    'run sequence duplicates rejected',
    'producer event duplicates rejected',
    'oversized event payloads rejected'
  )
) as foundation_acceptance;

rollback;
