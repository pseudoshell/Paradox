import { type NextRequest } from 'next/server';
import {
  fileApiErrorResponse,
  fileUploadGrantResponse,
  readFileJson,
  requireFileSameOrigin,
} from '@/lib/files/http.server';
import { cloudFileUploadService } from '@/lib/files/upload-service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.files.upload-grants',
      maxHits: 60,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireFileSameOrigin(request);
    const input = await readFileJson(request);
    const grant = await cloudFileUploadService.createGrant(input);
    return fileUploadGrantResponse(grant);
  } catch (error) {
    return fileApiErrorResponse(error);
  }
}
