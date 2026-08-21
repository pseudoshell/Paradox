import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseSupabaseAdminEnvironment } from './admin-env';
import type { Database } from './database.types';

let adminClient: SupabaseClient<Database> | undefined;

/**
 * Returns the process-wide privileged client for narrowly scoped server adapters.
 * This module is guarded by `server-only`; callers must authorize before using it.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> {
  if (adminClient) {
    return adminClient;
  }

  const { secretKey, url } = parseSupabaseAdminEnvironment({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  });

  adminClient = createClient<Database>(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  return adminClient;
}
