import type { NextRequest } from 'next/server';
import { updateSupabaseSession } from '@/lib/supabase/proxy';
import { buildContentSecurityPolicy } from '@/lib/http/content-security-policy';
import { getPublicSupabaseEnvironment } from '@/lib/supabase/env';

function createNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString('base64');
}

export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const contentSecurityPolicy = buildContentSecurityPolicy({
    environment: process.env.NODE_ENV,
    supabaseUrl: getPublicSupabaseEnvironment().url,
    nonce,
  });

  // Next reads the nonce off the forwarded request header and stamps it onto
  // the script elements it emits; the response header is what the browser sees.
  const response = await updateSupabaseSession(request, {
    'x-nonce': nonce,
    'Content-Security-Policy': contentSecurityPolicy,
  });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy);
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2)$).*)',
  ],
};
