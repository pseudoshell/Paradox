import { type NextRequest } from 'next/server';
import {
  artifactApiErrorResponse,
  artifactApiResponse,
} from '@/lib/artifacts/http.server';
import { cloudArtifactPersistenceService } from '@/lib/artifacts/cloud/service.server';
import { parseArtifactId } from '@/lib/artifacts/cloud/validation';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ArtifactRouteContext {
  params: Promise<{ artifactId: string }>;
}

export async function GET(
  request: NextRequest,
  routeContext: ArtifactRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.artifacts',
      maxHits: 120,
      windowType: '1m',
    });
    if (security instanceof Response) return security;

    const { artifactId: rawArtifactId } = await routeContext.params;
    const artifactId = parseArtifactId(rawArtifactId);
    const bundle = await cloudArtifactPersistenceService.read(
      artifactId,
      security.context,
    );
    return artifactApiResponse({ bundle });
  } catch (error) {
    return artifactApiErrorResponse(error);
  }
}
