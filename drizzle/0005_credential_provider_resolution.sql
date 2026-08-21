CREATE FUNCTION "public"."vault_resolve_provider_credential"(
  "target_workspace_id" uuid,
  "target_actor_id" uuid,
  "target_credential_id" uuid,
  "proposed_audit_event_id" uuid,
  "expected_purpose" text,
  "expected_provider" text
)
RETURNS TABLE (
  "credential_id" uuid,
  "purpose" text,
  "envelope_version" integer,
  "algorithm" text,
  "key_version" text,
  "ciphertext" text,
  "data_nonce" text,
  "data_tag" text,
  "wrapped_key" text,
  "wrapping_nonce" text,
  "wrapping_tag" text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM private.credentials AS credential
    WHERE credential.workspace_id = target_workspace_id
      AND credential.id = target_credential_id
      AND credential.purpose = expected_purpose
      AND credential.provider = expected_provider
      AND credential.status = 'active'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Credential operation is not permitted.';
  END IF;

  RETURN QUERY
  SELECT resolved.*
  FROM public.vault_resolve_credential(
    target_workspace_id,
    target_actor_id,
    target_credential_id,
    proposed_audit_event_id,
    expected_purpose
  ) AS resolved;
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION
  "public"."vault_resolve_provider_credential"(uuid, uuid, uuid, uuid, text, text)
FROM PUBLIC, anon, authenticated;--> statement-breakpoint

GRANT EXECUTE ON FUNCTION
  "public"."vault_resolve_provider_credential"(uuid, uuid, uuid, uuid, text, text)
TO service_role;--> statement-breakpoint

NOTIFY pgrst, 'reload schema';
