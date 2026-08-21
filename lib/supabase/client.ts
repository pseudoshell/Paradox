'use client';

import { createBrowserClient } from '@supabase/ssr';
import { getPublicSupabaseEnvironment } from './env';
import type { Database } from './database.types';

export function createSupabaseBrowserClient() {
  const { publishableKey, url } = getPublicSupabaseEnvironment();
  return createBrowserClient<Database>(url, publishableKey);
}
