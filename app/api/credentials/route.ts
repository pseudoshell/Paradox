import { type NextRequest } from 'next/server';
import {
  credentialErrorResponse,
  credentialResponse,
  parseCredentialLimit,
  readCredentialInput,
  requireSameOrigin,
} from '@/lib/credentials/http.server';
import { credentialVaultRepository } from '@/lib/credentials/repository.server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { logRequestSecurityEvent } from '@/lib/security/request-audit.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials',
      maxHits: 30,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const limit = parseCredentialLimit(request.nextUrl.searchParams.get('limit'));
    const credentials = await credentialVaultRepository.list(security.context, limit);
    return credentialResponse({ credentials });
  } catch (error) {
    return credentialErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const security = await enforceRequestSecurity(request, {
      bucketPrefix: 'api.credentials',
      maxHits: 30,
      windowType: '1m',
    });
    if (security instanceof Response) return security;
    requireSameOrigin(request);
    const input = await readCredentialInput(request);
    const credential = await credentialVaultRepository.create(security.context, input);
    await logRequestSecurityEvent(request, security.context, {
      details: {
        outcome: 'success',
        provider: credential.provider,
        purpose: credential.purpose,
      },
      eventType: 'credential.created',
      targetResource: `credential:${credential.id}`,
    });
    return credentialResponse({ credential }, 201);
  } catch (error) {
    return credentialErrorResponse(error);
  }
}
