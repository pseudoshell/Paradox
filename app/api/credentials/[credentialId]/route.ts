import { type NextRequest } from 'next/server';
import {
  credentialErrorResponse,
  credentialResponse,
  parseCredentialId,
  readRotationInput,
  requireSameOrigin,
} from '@/lib/credentials/http.server';
import { credentialVaultRepository } from '@/lib/credentials/repository.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface CredentialRouteContext {
  params: Promise<{ credentialId: string }>;
}

export async function PATCH(
  request: NextRequest,
  routeContext: CredentialRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireSameOrigin(request);
    const { credentialId: rawCredentialId } = await routeContext.params;
    const credentialId = parseCredentialId(rawCredentialId);
    const { purpose, secret } = await readRotationInput(request);
    const credential = await credentialVaultRepository.rotate(
      security.context,
      credentialId,
      purpose,
      secret,
    );
    await logRequestSecurityEvent(request, security.context, {
      details: { outcome: 'success', purpose: credential.purpose },
      eventType: 'credential.rotated',
      targetResource: `credential:${credential.id}`,
    });
    return credentialResponse({ credential });
  } catch (error) {
    return credentialErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  routeContext: CredentialRouteContext,
) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireSameOrigin(request);
    const { credentialId: rawCredentialId } = await routeContext.params;
    const credentialId = parseCredentialId(rawCredentialId);
    const credential = await credentialVaultRepository.revoke(
      security.context,
      credentialId,
    );
    await logRequestSecurityEvent(request, security.context, {
      details: { outcome: 'success', status: credential.status },
      eventType: 'credential.deleted',
      targetResource: `credential:${credential.id}`,
    });
    return credentialResponse({ credential });
  } catch (error) {
    return credentialErrorResponse(error);
  }
}
