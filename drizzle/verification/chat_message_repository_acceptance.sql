begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('40000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'wormhole-chat-a@example.invalid', now(), now()),
  ('40000000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'wormhole-chat-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000020a1',
  '01900000-0000-7000-8000-0000000020b1'
);
select * from public.bootstrap_personal_workspace(
  '40000000-0000-4000-8000-0000000000a2',
  '01900000-0000-7000-8000-0000000020a2',
  '01900000-0000-7000-8000-0000000020b2'
);

do $browser_denial$
begin
  if has_function_privilege(
    'authenticated',
    'public.chat_append_message(uuid,uuid,uuid,uuid,text,text,jsonb,jsonb)',
    'execute'
  ) then
    raise exception 'authenticated role can invoke chat mutation RPCs';
  end if;
end
$browser_denial$;

select * from public.chat_create(
  '01900000-0000-7000-8000-0000000020b1',
  '01900000-0000-7000-8000-0000000020a1',
  '01900000-0000-7000-8000-0000000020c1',
  'Acceptance chat',
  'acceptance-model',
  'chat'
);

select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000020b1',
  '01900000-0000-7000-8000-0000000020a1',
  '01900000-0000-7000-8000-0000000020c1',
  '01900000-0000-7000-8000-0000000020d1',
  'user',
  'first',
  '[]'::jsonb,
  '[]'::jsonb
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000020b1',
  '01900000-0000-7000-8000-0000000020a1',
  '01900000-0000-7000-8000-0000000020c1',
  '01900000-0000-7000-8000-0000000020d2',
  'assistant',
  'second',
  '[]'::jsonb,
  '[]'::jsonb
);

-- A retried primitive with the same ID and payload returns the original row.
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000020b1',
  '01900000-0000-7000-8000-0000000020a1',
  '01900000-0000-7000-8000-0000000020c1',
  '01900000-0000-7000-8000-0000000020d2',
  'assistant',
  'second',
  '[]'::jsonb,
  '[]'::jsonb
);

do $assertions$
declare
  positions bigint[];
begin
  select array_agg(message.position order by message.position)
  into positions
  from public.chat_list_messages(
    '01900000-0000-7000-8000-0000000020b1',
    '01900000-0000-7000-8000-0000000020a1',
    '01900000-0000-7000-8000-0000000020c1',
    -1,
    10
  ) as message;

  if positions <> array[0, 1]::bigint[] then
    raise exception 'message positions are not deterministic: %', positions;
  end if;
  if (
    select count(*) from public.chat_list(
      '01900000-0000-7000-8000-0000000020b1',
      '01900000-0000-7000-8000-0000000020a1',
      10, null, null, false
    )
  ) <> 1 then
    raise exception 'chat cursor read did not return the expected record';
  end if;

  begin
    perform public.chat_list_messages(
      '01900000-0000-7000-8000-0000000020b2',
      '01900000-0000-7000-8000-0000000020a2',
      '01900000-0000-7000-8000-0000000020c1',
      -1,
      10
    );
    raise exception 'cross-tenant chat read unexpectedly succeeded';
  exception
    when no_data_found then null;
  end;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'browser mutation denied',
    'active membership required',
    'cross-tenant read denied',
    'message positions serialized',
    'same-ID retry idempotent',
    'cursor reads deterministic'
  )
) as chat_message_repository_acceptance;

rollback;
