export interface PublicSupabaseEnvironment {
  publishableKey: string;
  url: string;
}

interface Environment {
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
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

export function parsePublicSupabaseEnvironment(
  environment: Environment,
): PublicSupabaseEnvironment {
  const url = requireEnvironmentValue(
    'NEXT_PUBLIC_SUPABASE_URL',
    environment.NEXT_PUBLIC_SUPABASE_URL,
  );
  const publishableKey = requireEnvironmentValue(
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must be a valid URL.');
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.hostname !== 'localhost') {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must use HTTPS outside local development.');
  }

  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must not contain credentials or parameters.');
  }

  if (!publishableKey.startsWith('sb_publishable_')) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must contain a modern sb_publishable_ key.',
    );
  }

  return { publishableKey, url: parsedUrl.toString().replace(/\/$/, '') };
}

export function getPublicSupabaseEnvironment(): PublicSupabaseEnvironment {
  return parsePublicSupabaseEnvironment({
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
}

export function validateVercelCloudEnvironment(
  environment: VercelEnvironment = {
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    VERCEL: process.env.VERCEL,
  },
): void {
  if (environment.VERCEL === '1') {
    parsePublicSupabaseEnvironment(environment);
  }
}
