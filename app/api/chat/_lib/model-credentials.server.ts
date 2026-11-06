import 'server-only';

import { isSameOriginRequest } from '@/lib/auth/http';
import { requireServerActorContext } from '@/lib/auth/server';
import type { ActorContext } from '@/lib/auth/context';
import {
  readModelCredentialSelectionHeaders,
  type ModelCredentialProvider,
  type ProviderCredentialSelection,
} from '@/lib/credentials/provider-selection';
import {
  providerCredentialResolver,
  type ResolvedProviderCredential,
} from '@/lib/credentials/provider-resolution.server';
import type { ProviderKeys } from './types';

export interface RequestModelCredential {
  apiKey: string;
  selection: ProviderCredentialSelection;
  source: ResolvedProviderCredential['source'];
}

const PROVIDER_KEY_FIELDS: Record<
  ModelCredentialProvider,
  keyof ProviderKeys
> = {
  google: 'geminiKey',
  inception: 'inceptionKey',
  mistral: 'mistralKey',
  nvidia: 'nvidiaKey',
  openrouter: 'openrouterKey',
  perplexity: 'perplexityKey',
  zenmux: 'zenmuxKey',
};

class ModelCredentialOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'ModelCredentialOriginError';
  }
}

export async function resolveRequestModelCredential(
  request: Request,
  provider: ModelCredentialProvider,
  actorContext?: ActorContext,
): Promise<RequestModelCredential> {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new ModelCredentialOriginError();
  }
  const context = actorContext ?? await requireServerActorContext();
  const selection = readModelCredentialSelectionHeaders(request.headers);
  const resolved = await providerCredentialResolver.resolveModelProvider(
    context,
    provider,
    selection,
  );
  return {
    ...resolved,
    selection,
  };
}

export function providerKeysForResolvedCredential(
  provider: ModelCredentialProvider,
  apiKey: string | null,
): ProviderKeys {
  const keys: ProviderKeys = {
    geminiKey: null,
    inceptionKey: null,
    mistralKey: null,
    nvidiaKey: null,
    openrouterKey: null,
    perplexityKey: null,
    zenmuxKey: null,
  };
  keys[PROVIDER_KEY_FIELDS[provider]] = apiKey;
  return keys;
}

export function credentialErrorResponse(error: unknown): Response | null {
  if (
    !error ||
    typeof error !== 'object' ||
    !('code' in error) ||
    typeof error.code !== 'string'
  ) {
    return null;
  }

  const status =
    'status' in error && typeof error.status === 'number'
      ? error.status
      : error.code === 'PROVIDER_CREDENTIAL_UNAVAILABLE'
        ? 503
        : 400;
  const message =
    error instanceof Error
      ? error.message
      : 'The selected provider credential is unavailable.';

  return Response.json(
    { code: error.code, error: message },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
