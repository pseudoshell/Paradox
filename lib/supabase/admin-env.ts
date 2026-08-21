export interface SupabaseAdminEnvironment {
  secretKey: string;
  url: string;
}

interface Environment {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
}

interface VercelEnvironment extends Environment {
  VERCEL?: string;
}

function requireEnvironmentValue(name: string, value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return normalized;
}

export function parseSupabaseAdminEnvironment(
  environment: Environment,
): SupabaseAdminEnvironment {
  const rawUrl = requireEnvironmentValue(
    'NEXT_PUBLIC_SUPABASE_URL',
    environment.NEXT_PUBLIC_SUPABASE_URL,
  );
  const secretKey = requireEnvironmentValue(
    'SUPABASE_SECRET_KEY',
    environment.SUPABASE_SECRET_KEY,
  );

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must be a valid URL.');
  }

  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must use HTTPS outside local development.');
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must not contain credentials or parameters.');
  }

  if (!secretKey.startsWith('sb_secret_')) {
    throw new Error('SUPABASE_SECRET_KEY must contain a modern sb_secret_ key.');
  }

  return {
    secretKey,
    url: url.toString().replace(/\/$/, ''),
  };
}

export function validateVercelAdminEnvironment(
  environment: VercelEnvironment = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    VERCEL: process.env.VERCEL,
  },
): void {
  if (environment.VERCEL === '1') {
    parseSupabaseAdminEnvironment(environment);
  }
}
