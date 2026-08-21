import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/database.types';
import { bootstrapPersonalWorkspace } from './bootstrap.server';
import { requireActiveActorContext, type ActorContext } from './context';
import { requireVerifiedIdentity } from './identity';

/**
 * Completes product onboarding only after Supabase has established and verified
 * the cookie session. Repeated callbacks resolve the same durable actor context.
 */
export async function completeProductAuthSession(
  supabase: SupabaseClient<Database>,
): Promise<ActorContext> {
  const identity = await requireVerifiedIdentity(supabase.auth);
  const bootstrap = await bootstrapPersonalWorkspace(identity);
  return requireActiveActorContext(identity, bootstrap);
}
