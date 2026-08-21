import 'server-only';

import { isAuthorizedBearerRequest } from '@/lib/security/bearer-authorization.server';
import { parseFileMaintenanceSecret } from './maintenance-env';

export function isAuthorizedFileCleanupRequest(request: Request): boolean {
  return isAuthorizedBearerRequest(request, parseFileMaintenanceSecret(process.env.CRON_SECRET));
}
