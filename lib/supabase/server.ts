import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from './database.types';
import { getPublicSupabaseEnvironment } from './env';

/**
 * Creates one request-scoped Supabase client using the caller's cookie session.
 * This boundary intentionally accepts only the publishable key and cannot elevate access.
 */
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  const { publishableKey, url } = getPublicSupabaseEnvironment();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, options, value }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate cookies. A later auth task will own
          // request proxy refresh behavior; Route Handlers can write normally.
        }
      },
    },
  });
}
