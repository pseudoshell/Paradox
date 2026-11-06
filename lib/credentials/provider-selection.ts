import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';

export const MODEL_CREDENTIAL_PROVIDERS = [
  'google',
  'inception',
  'mistral',
  'nvidia',
  'openrouter',
  'perplexity',
  'zenmux',
] as const;

export const SEARCH_CREDENTIAL_PROVIDERS = [
  'exa',
  'firecrawl',
  'tavily',
] as const;

export const MODEL_CREDENTIAL_SOURCE_HEADER =
  'x-paradox-model-credential-source';
export const MODEL_CREDENTIAL_ID_HEADER =
  'x-paradox-model-credential-id';

export type ModelCredentialProvider =
  (typeof MODEL_CREDENTIAL_PROVIDERS)[number];
export type SearchCredentialProvider =
  (typeof SEARCH_CREDENTIAL_PROVIDERS)[number];

export interface PlatformCredentialSelection {
  source: 'platform';
}

export interface ByokCredentialSelection {
  credentialId: ProductId;
  source: 'byok';
}

export type ProviderCredentialSelection =
  | PlatformCredentialSelection
  | ByokCredentialSelection;

const selectionSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('platform') }).strict(),
  z
    .object({
      credentialId: z.string().uuid(),
      source: z.literal('byok'),
    })
    .strict(),
]);

export class ProviderCredentialSelectionError extends Error {
  readonly code = 'INVALID_CREDENTIAL_SELECTION';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The provider credential selection is invalid.');
    this.name = 'ProviderCredentialSelectionError';
  }
}

export function parseProviderCredentialSelection(
  value: unknown,
): ProviderCredentialSelection {
  try {
    const selection = selectionSchema.parse(value);
    if (selection.source === 'platform') {
      return selection;
    }
    return {
      credentialId: selection.credentialId as ProductId,
      source: selection.source,
    };
  } catch {
    throw new ProviderCredentialSelectionError();
  }
}

export function readModelCredentialSelectionHeaders(
  headers: Pick<Headers, 'get'>,
): ProviderCredentialSelection {
  const source = headers.get(MODEL_CREDENTIAL_SOURCE_HEADER);
  const credentialId = headers.get(MODEL_CREDENTIAL_ID_HEADER);
  return parseProviderCredentialSelection(
    source === 'byok'
      ? { credentialId, source }
      : { source, ...(credentialId === null ? {} : { credentialId }) },
  );
}
