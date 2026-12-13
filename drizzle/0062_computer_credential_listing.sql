-- The vault lists credentials through a function whose purpose allow-list is
-- written inside it. A new purpose stored by the table's check constraint is
-- invisible until that list names it too, which is how a workspace key can be
-- saved and then never found. This adds it in place, and is safe to re-run.
DO $$
DECLARE
  definition text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'vault_list_credentials'
  LIMIT 1;

  IF definition IS NULL OR definition LIKE '%computer-provider-key%' THEN
    RETURN;
  END IF;

  definition := replace(
    definition,
    '''connector-api-key'', ''model-provider-key''',
    '''computer-provider-key'', ''connector-api-key'', ''model-provider-key'''
  );

  IF definition NOT LIKE '%computer-provider-key%' THEN
    RAISE EXCEPTION 'vault_list_credentials does not carry the purpose list this migration expects';
  END IF;

  EXECUTE definition;
END $$;
