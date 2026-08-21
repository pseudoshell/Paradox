begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-000000000111', 'authenticated', 'authenticated', 'wormhole-research-submit-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-000000000112', 'authenticated', 'authenticated', 'wormhole-research-submit-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-000000000111',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-000000000112',
  '01900000-0000-7000-8000-0000000092a2',
  '01900000-0000-7000-8000-0000000092b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092c1',
  'Research submission acceptance', 'gemini-2.5-flash', 'research'
);
select * from public.vault_create_credential(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092d1',
  '01900000-0000-7000-8000-0000000092d2',
  'model-provider-key', 'google', 'Research Google key', 'masked',
  '[]'::jsonb, 1, 'A256GCM', 'v1', 'ciphertext', 'data-nonce',
  'data-tag', 'wrapped-key', 'wrapping-nonce', 'wrapping-tag'
);

create temporary table platform_submission on commit drop as
select * from public.research_submit(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092c1',
  '01900000-0000-7000-8000-0000000092e1',
  '01900000-0000-7000-8000-0000000092e2',
  '01900000-0000-7000-8000-0000000092e3',
  '01900000-0000-7000-8000-0000000092e4',
  '01900000-0000-7000-8000-0000000092e5', repeat('3', 64),
  'google', 'gemini-2.5-flash', 'research platform topic', '[]'::jsonb,
  'platform', null
);

-- Exact replay returns the authoritative reservation without new rows.
select * from public.research_submit(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092c1',
  '01900000-0000-7000-8000-0000000092f1',
  '01900000-0000-7000-8000-0000000092f2',
  '01900000-0000-7000-8000-0000000092f3',
  '01900000-0000-7000-8000-0000000092f4',
  '01900000-0000-7000-8000-0000000092e5', repeat('3', 64),
  'google', 'gemini-2.5-flash', 'research platform topic', '[]'::jsonb,
  'platform', null
);

create temporary table byok_submission on commit drop as
select * from public.research_submit(
  '01900000-0000-7000-8000-0000000092b1',
  '01900000-0000-7000-8000-0000000092a1',
  '01900000-0000-7000-8000-0000000092c1',
  '01900000-0000-7000-8000-0000000092e6',
  '01900000-0000-7000-8000-0000000092e7',
  '01900000-0000-7000-8000-0000000092e8',
  '01900000-0000-7000-8000-0000000092e9',
  '01900000-0000-7000-8000-0000000092ea', repeat('4', 64),
  'google', 'gemini-2.5-flash', 'research byok topic', '[]'::jsonb,
  'byok', '01900000-0000-7000-8000-0000000092d1'
);

do $acceptance$
begin
  if not exists (
    select 1
    from platform_submission AS receipt
    join public.generation_runs AS run on run.id = receipt.run_id
    join public.run_events AS event
      on event.workspace_id = run.workspace_id
      and event.run_id = run.id and event.sequence = 1
    where run.operation_type = 'research'
      and run.credential_source = 'platform'
      and run.credential_id is null
      and event.producer = 'paradox.chat'
  ) then
    raise exception 'platform research reservation is incomplete';
  end if;

  if not exists (
    select 1
    from byok_submission AS receipt
    join public.generation_runs AS run on run.id = receipt.run_id
    where run.credential_source = 'byok'
      and run.credential_id = '01900000-0000-7000-8000-0000000092d1'
  ) then
    raise exception 'BYOK credential was not structurally bound';
  end if;

  if (
    select count(*) from public.generation_runs
    where idempotency_key = '01900000-0000-7000-8000-0000000092e5'
  ) <> 1 then
    raise exception 'research replay created duplicate state';
  end if;

  if has_function_privilege(
    'anon',
    'public.research_submit(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,jsonb,text,uuid)',
    'execute'
  ) or has_function_privilege(
    'authenticated',
    'public.research_submit(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,jsonb,text,uuid)',
    'execute'
  ) or not has_function_privilege(
    'service_role',
    'public.research_submit(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,jsonb,text,uuid)',
    'execute'
  ) then
    raise exception 'research submission privileges are unsafe';
  end if;

  begin
    perform public.research_submit(
      '01900000-0000-7000-8000-0000000092b2',
      '01900000-0000-7000-8000-0000000092a2',
      '01900000-0000-7000-8000-0000000092c1',
      '01900000-0000-7000-8000-0000000092f5',
      '01900000-0000-7000-8000-0000000092f6',
      '01900000-0000-7000-8000-0000000092f7',
      '01900000-0000-7000-8000-0000000092f8',
      '01900000-0000-7000-8000-0000000092f9', repeat('5', 64),
      'google', 'gemini-2.5-flash', 'cross tenant', '[]'::jsonb,
      'platform', null
    );
    raise exception 'cross-tenant research reservation unexpectedly succeeded';
  exception when no_data_found then null;
  end;

  begin
    perform public.research_submit(
      '01900000-0000-7000-8000-0000000092b1',
      '01900000-0000-7000-8000-0000000092a1',
      '01900000-0000-7000-8000-0000000092c1',
      '01900000-0000-7000-8000-0000000092fa',
      '01900000-0000-7000-8000-0000000092fb',
      '01900000-0000-7000-8000-0000000092fc',
      '01900000-0000-7000-8000-0000000092fd',
      '01900000-0000-7000-8000-0000000092fe', repeat('6', 64),
      'mistral', 'gemini-2.5-flash', 'wrong provider', '[]'::jsonb,
      'byok', '01900000-0000-7000-8000-0000000092d1'
    );
    raise exception 'provider-mismatched BYOK binding unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end
$acceptance$;

rollback;
