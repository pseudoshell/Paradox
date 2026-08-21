begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  (
    '30000000-0000-4000-8000-0000000000a1',
    'authenticated',
    'authenticated',
    'wormhole-vault-a@example.invalid',
    now(),
    now()
  ),
  (
    '30000000-0000-4000-8000-0000000000b1',
    'authenticated',
    'authenticated',
    'wormhole-vault-b@example.invalid',
    now(),
    now()
  );

set local role service_role;

select *
from public.bootstrap_personal_workspace(
  '30000000-0000-4000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000010a1',
  '01900000-0000-7000-8000-0000000010a2'
);

select *
from public.bootstrap_personal_workspace(
  '30000000-0000-4000-8000-0000000000b1',
  '01900000-0000-7000-8000-0000000010b1',
  '01900000-0000-7000-8000-0000000010b2'
);

do $privileges$
begin
  if has_table_privilege('anon', 'private.credentials', 'select')
    or has_table_privilege('authenticated', 'private.credentials', 'select')
    or has_table_privilege(
      'authenticated',
      'private.credential_audit_events',
      'select'
    )
  then
    raise exception 'browser role can read the credential vault';
  end if;

  if has_function_privilege(
    'authenticated',
    'public.vault_resolve_credential(uuid,uuid,uuid,uuid,text)',
    'execute'
  ) then
    raise exception 'browser role can execute the credential vault';
  end if;
end
$privileges$;

select *
from public.vault_create_credential(
  '01900000-0000-7000-8000-0000000010a2',
  '01900000-0000-7000-8000-0000000010a1',
  '01900000-0000-7000-8000-0000000010c1',
  '01900000-0000-7000-8000-0000000010d1',
  'model-provider-key',
  'gemini',
  'Default',
  '••••test',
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

do $tenant_denial$
begin
  begin
    perform public.vault_resolve_credential(
      '01900000-0000-7000-8000-0000000010a2',
      '01900000-0000-7000-8000-0000000010b1',
      '01900000-0000-7000-8000-0000000010c1',
      '01900000-0000-7000-8000-0000000010d2',
      'model-provider-key'
    );
    raise exception 'cross-tenant credential resolution succeeded';
  exception
    when insufficient_privilege then null;
  end;
end
$tenant_denial$;

insert into public.memberships (workspace_id, actor_id, role, status)
values (
  '01900000-0000-7000-8000-0000000010a2',
  '01900000-0000-7000-8000-0000000010b1',
  'member',
  'active'
);

select *
from public.vault_resolve_credential(
  '01900000-0000-7000-8000-0000000010a2',
  '01900000-0000-7000-8000-0000000010b1',
  '01900000-0000-7000-8000-0000000010c1',
  '01900000-0000-7000-8000-0000000010d3',
  'model-provider-key'
);

do $role_denial$
begin
  begin
    perform public.vault_rotate_credential(
      '01900000-0000-7000-8000-0000000010a2',
      '01900000-0000-7000-8000-0000000010b1',
      '01900000-0000-7000-8000-0000000010c1',
      '01900000-0000-7000-8000-0000000010d4',
      'model-provider-key',
      '••••next',
      1,
      'A256GCM',
      'v2',
      'ciphertext-next',
      'data-nonce-next',
      'data-tag-next',
      'wrapped-key-next',
      'wrapping-nonce-next',
      'wrapping-tag-next'
    );
    raise exception 'member rotated a credential';
  exception
    when insufficient_privilege then null;
  end;
end
$role_denial$;

select *
from public.vault_rotate_credential(
  '01900000-0000-7000-8000-0000000010a2',
  '01900000-0000-7000-8000-0000000010a1',
  '01900000-0000-7000-8000-0000000010c1',
  '01900000-0000-7000-8000-0000000010d5',
  'model-provider-key',
  '••••next',
  1,
  'A256GCM',
  'v2',
  'ciphertext-next',
  'data-nonce-next',
  'data-tag-next',
  'wrapped-key-next',
  'wrapping-nonce-next',
  'wrapping-tag-next'
);

select *
from public.vault_revoke_credential(
  '01900000-0000-7000-8000-0000000010a2',
  '01900000-0000-7000-8000-0000000010a1',
  '01900000-0000-7000-8000-0000000010c1',
  '01900000-0000-7000-8000-0000000010d6'
);

do $audit_and_revocation$
begin
  if (
    select array_agg(action order by occurred_at, id)
    from private.credential_audit_events
    where credential_id = '01900000-0000-7000-8000-0000000010c1'
  ) <> array['created', 'resolved', 'rotated', 'revoked'] then
    raise exception 'credential audit sequence is incomplete';
  end if;

  begin
    perform public.vault_resolve_credential(
      '01900000-0000-7000-8000-0000000010a2',
      '01900000-0000-7000-8000-0000000010a1',
      '01900000-0000-7000-8000-0000000010c1',
      '01900000-0000-7000-8000-0000000010d7',
      'model-provider-key'
    );
    raise exception 'revoked credential was resolved';
  exception
    when insufficient_privilege then null;
  end;
end
$audit_and_revocation$;

reset role;

select jsonb_build_object(
  'status',
  'passed',
  'assertions',
  jsonb_build_array(
    'browser vault access denied',
    'cross-tenant resolution denied',
    'active member resolution allowed',
    'member management denied',
    'owner rotation and revocation allowed',
    'audit sequence complete',
    'revoked credential resolution denied'
  )
) as credential_vault_acceptance;

rollback;
