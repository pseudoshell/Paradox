import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { bootstrapPersonalWorkspace } from './bootstrap.server';
import {
  requireActiveActorContext,
  type ActorContext,
} from './context';
import {
  requireVerifiedIdentity,
  type VerifiedIdentity,
} from './identity';

/**
 * The single request-scoped entry point for establishing product identity.
 * Workspace membership and resource authorization are resolved separately.
 */
export async function requireServerIdentity(): Promise<VerifiedIdentity> {
  const supabase = await createSupabaseServerClient();
  return requireVerifiedIdentity(supabase.auth);
}

/**
 * The trusted entry point for authenticated product operations.
 * Authentication is verified before the privileged, narrowly scoped bootstrap RPC.
 */
export async function requireServerActorContext(): Promise<ActorContext> {
  const identity = await requireServerIdentity();
  const bootstrap = await bootstrapPersonalWorkspace(identity);
  return requireActiveActorContext(identity, bootstrap);
}
