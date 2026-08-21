CREATE INDEX connector_catalog_owner_membership_idx
  ON public.connector_catalog(owner_workspace_id, created_by_actor_id)
  WHERE owner_workspace_id IS NOT NULL;
