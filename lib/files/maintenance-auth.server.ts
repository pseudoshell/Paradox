import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';
import { parseFileMaintenanceSecret } from './maintenance-env';

const MAX_AUTHORIZATION_HEADER_LENGTH = 512;

export function isAuthorizedFileCleanupRequest(request: Request): boolean {
  const secret = parseFileMaintenanceSecret(process.env.CRON_SECRET);
  const authorization = request.headers.get('authorization') ?? '';
  if (
    !secret ||
    authorization.length > MAX_AUTHORIZATION_HEADER_LENGTH
  ) {
    return false;
  }

  return timingSafeEqual(
    digest(authorization),
    digest(`Bearer ${secret}`),
  );
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}
