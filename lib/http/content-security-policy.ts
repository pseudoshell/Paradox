/**
 * Builds the Content-Security-Policy header value for the application.
 *
 * Production policy is strict: no eval, and cross-origin connect is limited to
 * the Supabase project origin (auth, database, realtime). Development keeps
 * `unsafe-eval` and permissive connect origins because Next.js dev tooling
 * (HMR, React Refresh) requires them.
 */

export interface ContentSecurityPolicyInput {
  environment: string | undefined;
  supabaseUrl: string;
  /**
   * Per-response nonce. When present the policy stops trusting inline scripts
   * and trusts only script elements carrying the nonce, which is what closes
   * the `'unsafe-inline'` hole. Requires every rendered page to be dynamic,
   * because a prerendered document cannot carry a request-scoped nonce.
   */
  nonce?: string;
}

const STYLE_SHEET_ORIGINS = 'https://api.fontshare.com https://fonts.googleapis.com';
const FONT_ORIGINS = 'https://cdn.fontshare.com https://fonts.gstatic.com';

export function buildContentSecurityPolicy(input: ContentSecurityPolicyInput): string {
  const isProduction = input.environment === 'production';

  const scriptSrc = input.nonce
    ? `script-src 'self' 'nonce-${input.nonce}' 'strict-dynamic'${isProduction ? '' : " 'unsafe-eval'"}`
    : isProduction
      ? "script-src 'self' 'unsafe-inline'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const supabaseOrigins = resolveHttpsOrigin(input.supabaseUrl);
  const productionConnectSrc = ['\'self\'', ...supabaseOrigins.map(origin => `https://${origin}`), ...supabaseOrigins.map(origin => `wss://${origin}`)];
  const connectSrc = isProduction
    ? `connect-src ${productionConnectSrc.join(' ')}`
    : "connect-src 'self' https: wss: ws:";

  return [
    "default-src 'self'",
    scriptSrc,
    `style-src 'self' 'unsafe-inline' ${STYLE_SHEET_ORIGINS}`,
    "img-src 'self' blob: data: https:",
    `font-src 'self' data: ${FONT_ORIGINS}`,
    connectSrc,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    // Same origin only: a PDF preview frames a first-party file route, while
    // any other site framing the app stays blocked.
    "frame-ancestors 'self'",
  ].join('; ');
}

function resolveHttpsOrigin(candidate: string): string[] {
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? [url.host] : [];
  } catch {
    return [];
  }
}
