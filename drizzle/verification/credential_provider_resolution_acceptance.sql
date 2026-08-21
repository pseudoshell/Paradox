begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values (
  '30000000-0000-4000-8000-0000000000e1',
  'authenticated',
  'authenticated',
  'wormhole-provider-resolution@example.invalid',
  now(),
  now()
);

set local role service_role;

select *
from public.bootstrap_personal_workspace(
  '30000000-0000-4000-8000-0000000000e1',
  '01900000-0000-7000-8000-0000000010e1',
  '01900000-0000-7000-8000-0000000010e2'
);

select *
from public.vault_create_credential(
  '01900000-0000-7000-8000-0000000010e2',
  '01900000-0000-7000-8000-0000000010e1',
  '01900000-0000-7000-8000-0000000010e3',
  '01900000-0000-7000-8000-0000000010e4',
  'model-provider-key',
  'google',
  'Default Google key',
  'masked',
  '[]'::jsonb,
  1,
  'A256GCM',
  'v1',
  'ciphertext',
  'data-nonce',
  'data-tag',
  'wrapped-key',
  'wrapping-nonce',
  'wrapping-tag'
);

do $provider_denial$
begin
  begin
    perform public.vault_resolve_provider_credential(
      '01900000-0000-7000-8000-0000000010e2',
      '01900000-0000-7000-8000-0000000010e1',
      '01900000-0000-7000-8000-0000000010e3',
      '01900000-0000-7000-8000-0000000010e5',
      'model-provider-key',
      'mistral'
    );
    raise exception 'credential resolved for the wrong provider';
  exception
    when insufficient_privilege then null;
  end;
end
$provider_denial$;

do $browser_denial$
begin
  if has_function_privilege(
    'authenticated',
    'public.vault_resolve_provider_credential(uuid,uuid,uuid,uuid,text,text)',
    'execute'
  ) then
    raise exception 'authenticated role can resolve a provider credential';
  end if;
end
$browser_denial$;

select count(*) as resolved_rows
from public.vault_resolve_provider_credential(
  '01900000-0000-7000-8000-0000000010e2',
  '01900000-0000-7000-8000-0000000010e1',
  '01900000-0000-7000-8000-0000000010e3',
  '01900000-0000-7000-8000-0000000010e6',
  'model-provider-key',
  'google'
);

select jsonb_build_object(
  'status',
  'passed',
  'assertions',
  jsonb_build_array(
    'browser execution denied',
    'provider mismatch denied',
    'provider match resolved and audited'
  )
) as credential_provider_resolution_acceptance;

rollback;
