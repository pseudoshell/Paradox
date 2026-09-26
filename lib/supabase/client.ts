'use client';

import { createBrowserClient } from '@supabase/ssr';
import { getPublicSupabaseEnvironment } from './env';
import type { Database } from './database.types';

let cachedBrowserClient: ReturnType<typeof createBrowserClient<Database>> | undefined;

export function createSupabaseBrowserClient() {
  if (cachedBrowserClient) {
    return cachedBrowserClient;
  }
  const { publishableKey, url } = getPublicSupabaseEnvironment();
  cachedBrowserClient = createBrowserClient<Database>(url, publishableKey);
  return cachedBrowserClient;
}
