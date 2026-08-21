import { type NextRequest } from 'next/server';
import {
  libraryApiErrorResponse,
  libraryDeletionResponse,
  libraryEntryResponse,
  requireLibrarySameOrigin,
} from '@/lib/library/http.server';
import { cloudLibraryService } from '@/lib/library/service.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface LibraryEntryRouteContext {
  params: Promise<{ entryId: string }>;
}

export async function GET(
  request: NextRequest,
  routeContext: LibraryEntryRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.library.read',
      maxHits: 60,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const { entryId } = await routeContext.params;
    return libraryEntryResponse(await cloudLibraryService.read(entryId));
  } catch (error) {
    return libraryApiErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  routeContext: LibraryEntryRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.library.delete',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireLibrarySameOrigin(request);
    const { entryId } = await routeContext.params;
    return libraryDeletionResponse(await cloudLibraryService.delete(entryId));
  } catch (error) {
    return libraryApiErrorResponse(error);
  }
}
