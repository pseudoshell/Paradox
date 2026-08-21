import { type NextRequest } from 'next/server';
import {
  libraryApiErrorResponse,
  libraryEntryResponse,
  libraryPageResponse,
  readLibraryJson,
  requireLibrarySameOrigin,
} from '@/lib/library/http.server';
import { cloudLibraryService } from '@/lib/library/service.server';
import { parseLibrarySearchParams } from '@/lib/library/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.library.read',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    return libraryPageResponse(await cloudLibraryService.list(
      parseLibrarySearchParams(request.nextUrl.searchParams),
    ));
  } catch (error) {
    return libraryApiErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.library.create',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireLibrarySameOrigin(request);
    return libraryEntryResponse(
      await cloudLibraryService.create(await readLibraryJson(request)),
      201,
    );
  } catch (error) {
    return libraryApiErrorResponse(error);
  }
}
