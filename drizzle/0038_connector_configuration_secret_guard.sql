CREATE FUNCTION "private"."connector_configuration_is_safe"("target" jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  item record;
  normalized_key text;
BEGIN
  IF pg_catalog.jsonb_typeof(target) = 'object' THEN
    FOR item IN SELECT key, value FROM pg_catalog.jsonb_each(target)
    LOOP
      normalized_key := pg_catalog.regexp_replace(
        pg_catalog.lower(item.key),
        '[^a-z0-9]',
        '',
        'g'
      );
      IF normalized_key = ANY (ARRAY[
        'accesstoken',
        'apikey',
        'authorization',
        'clientsecret',
        'credential',
        'password',
        'privatekey',
        'refreshtoken',
        'secret',
        'token'
      ]::text[]) THEN
        RETURN false;
      END IF;
      IF NOT private.connector_configuration_is_safe(item.value) THEN
        RETURN false;
      END IF;
    END LOOP;
  ELSIF pg_catalog.jsonb_typeof(target) = 'array' THEN
    FOR item IN SELECT value FROM pg_catalog.jsonb_array_elements(target)
    LOOP
      IF NOT private.connector_configuration_is_safe(item.value) THEN
        RETURN false;
      END IF;
    END LOOP;
  END IF;

  RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION private.connector_configuration_is_safe(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.connector_configuration_is_safe(jsonb)
  TO service_role;
--> statement-breakpoint
ALTER TABLE public.connector_installations
  ADD CONSTRAINT connector_installations_configuration_no_secrets_check
  CHECK (private.connector_configuration_is_safe(configuration))
  NOT VALID;
ALTER TABLE public.connector_installations
  VALIDATE CONSTRAINT connector_installations_configuration_no_secrets_check;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
