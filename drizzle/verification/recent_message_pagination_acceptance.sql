begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('60000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'wormhole-page-a@example.invalid', now(), now()),
  ('60000000-0000-4000-8000-0000000000e2', 'authenticated', 'authenticated', 'wormhole-page-b@example.invalid', now(), now());

set local role service_role;

select * from public.bootstrap_personal_workspace(
  '60000000-0000-4000-8000-0000000000e1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091b1'
);
select * from public.bootstrap_personal_workspace(
  '60000000-0000-4000-8000-0000000000e2',
  '01900000-0000-7000-8000-0000000091a2',
  '01900000-0000-7000-8000-0000000091b2'
);
select * from public.chat_create(
  '01900000-0000-7000-8000-0000000091b1',
  '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1',
  'Pagination acceptance', 'acceptance-model', 'chat'
);

select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000091b1', '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1', '01900000-0000-7000-8000-0000000091d1',
  'user', 'message-0', '[]', '[]'
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000091b1', '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1', '01900000-0000-7000-8000-0000000091d2',
  'assistant', 'message-1', '[]', '[]'
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000091b1', '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1', '01900000-0000-7000-8000-0000000091d3',
  'user', 'message-2', '[]', '[]'
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000091b1', '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1', '01900000-0000-7000-8000-0000000091d4',
  'assistant', 'message-3', '[]', '[]'
);
select * from public.chat_append_message(
  '01900000-0000-7000-8000-0000000091b1', '01900000-0000-7000-8000-0000000091a1',
  '01900000-0000-7000-8000-0000000091c1', '01900000-0000-7000-8000-0000000091d5',
  'user', 'message-4', '[]', '[]'
);

do $assertions$
declare
  latest_positions bigint[];
  older_positions bigint[];
begin
  select array_agg(message.position order by message.position)
  into latest_positions
  from public.chat_list_messages_before(
    '01900000-0000-7000-8000-0000000091b1',
    '01900000-0000-7000-8000-0000000091a1',
    '01900000-0000-7000-8000-0000000091c1',
    null,
    3
  ) as message;
  if latest_positions <> array[2, 3, 4]::bigint[] then
    raise exception 'latest message window is invalid: %', latest_positions;
  end if;

  select array_agg(message.position order by message.position)
  into older_positions
  from public.chat_list_messages_before(
    '01900000-0000-7000-8000-0000000091b1',
    '01900000-0000-7000-8000-0000000091a1',
    '01900000-0000-7000-8000-0000000091c1',
    2,
    3
  ) as message;
  if older_positions <> array[0, 1]::bigint[] then
    raise exception 'older message window is invalid: %', older_positions;
  end if;

  begin
    perform public.chat_list_messages_before(
      '01900000-0000-7000-8000-0000000091b2',
      '01900000-0000-7000-8000-0000000091a2',
      '01900000-0000-7000-8000-0000000091c1', null, 20
    );
    raise exception 'cross-tenant message window unexpectedly succeeded';
  exception when no_data_found then null;
  end;

  if has_function_privilege('anon', 'public.chat_list_messages_before(uuid,uuid,uuid,bigint,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.chat_list_messages_before(uuid,uuid,uuid,bigint,integer)', 'execute')
  then
    raise exception 'browser roles can invoke server-only message pagination';
  end if;
end
$assertions$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', jsonb_build_array(
    'latest bounded window',
    'older keyset window',
    'chronological response order',
    'cross-tenant denial',
    'browser-role denial'
  )
) as recent_message_pagination_acceptance;

rollback;
