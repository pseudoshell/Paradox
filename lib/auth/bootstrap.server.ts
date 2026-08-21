import 'server-only';

import { createProductId } from '@/lib/cloud/ids';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import type { BootstrapRecord } from './context';
import type { VerifiedIdentity } from './identity';

/**
 * Atomically creates or resolves the actor, personal workspace, and owner membership.
 * The verified auth subject is supplied by the server and never accepted from a client.
 */
export async function bootstrapPersonalWorkspace(
  identity: VerifiedIdentity,
): Promise<BootstrapRecord | null> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .rpc<
      'bootstrap_personal_workspace',
      Database['public']['Functions']['bootstrap_personal_workspace']['Args']
    >('bootstrap_personal_workspace', {
      proposed_actor_id: createProductId(),
      proposed_workspace_id: createProductId(),
      target_auth_user_id: identity.authUserId,
    })
    .single();

  if (error) {
    throw new Error('Unable to establish the authenticated product context.', {
      cause: error,
    });
  }

  return data;
}
