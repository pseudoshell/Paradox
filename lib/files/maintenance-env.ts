const CRON_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export function parseFileMaintenanceSecret(value: unknown): string | null {
  return typeof value === 'string' && CRON_SECRET_PATTERN.test(value)
    ? value
    : null;
}

export function validateVercelFileMaintenanceEnvironment(): void {
  if (
    process.env.VERCEL &&
    !parseFileMaintenanceSecret(process.env.CRON_SECRET)
  ) {
    throw new Error(
      'CRON_SECRET must be a 32-128 character base64url value on Vercel.',
    );
  }
}
