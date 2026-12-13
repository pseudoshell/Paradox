import { z } from 'zod';

const credentialPurposeSchema = z.enum([
  'computer-provider-key',
  'connector-api-key',
  'model-provider-key',
  'search-provider-key',
  'webhook-secret',
]);
const credentialMetadataSchema = z.object({
  createdAt: z.string(),
  createdByActorId: z.string().uuid(),
  hint: z.string().nullable(),
  id: z.string().uuid(),
  keyVersion: z.string(),
  label: z.string(),
  lastUsedAt: z.string().nullable(),
  provider: z.string(),
  purpose: credentialPurposeSchema,
  revokedAt: z.string().nullable(),
  scopes: z.array(z.string()),
  status: z.enum(['active', 'revoked']),
  updatedAt: z.string(),
  workspaceId: z.string().uuid(),
});
const errorSchema = z.object({
  code: z.string(),
  message: z.string(),
  request_id: z.string().uuid(),
  retryable: z.boolean(),
});

export type CloudCredentialMetadata = z.infer<typeof credentialMetadataSchema>;
export type CloudCredentialPurpose = z.infer<typeof credentialPurposeSchema>;

export interface CreateCloudCredentialInput {
  label: string;
  provider: string;
  purpose: CloudCredentialPurpose;
  scopes?: string[];
  secret: string;
}

export interface RotateCloudCredentialInput {
  purpose: CloudCredentialPurpose;
  secret: string;
}

export class CloudCredentialApiError extends Error {
  readonly code: string;
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly status: number;

  constructor({
    code = 'CREDENTIAL_REQUEST_FAILED',
    message = 'The credential operation could not be completed.',
    requestId = null,
    retryable = false,
    status,
  }: {
    code?: string;
    message?: string;
    requestId?: string | null;
    retryable?: boolean;
    status: number;
  }) {
    super(message);
    this.name = 'CloudCredentialApiError';
    this.code = code;
    this.requestId = requestId;
    this.retryable = retryable;
    this.status = status;
  }
}

export async function listCloudCredentials(
  signal?: AbortSignal,
): Promise<CloudCredentialMetadata[]> {
  const value = await credentialRequest('/api/credentials?limit=100', {
    method: 'GET',
    signal,
  });
  return z
    .object({ credentials: z.array(credentialMetadataSchema) })
    .parse(value).credentials;
}

export async function createCloudCredential(
  input: CreateCloudCredentialInput,
): Promise<CloudCredentialMetadata> {
  const value = await credentialRequest('/api/credentials', {
    body: JSON.stringify(input),
    method: 'POST',
  });
  return z.object({ credential: credentialMetadataSchema }).parse(value)
    .credential;
}

export async function rotateCloudCredential(
  credentialId: string,
  input: RotateCloudCredentialInput,
): Promise<CloudCredentialMetadata> {
  const value = await credentialRequest(
    `/api/credentials/${encodeURIComponent(credentialId)}`,
    {
      body: JSON.stringify(input),
      method: 'PATCH',
    },
  );
  return z.object({ credential: credentialMetadataSchema }).parse(value)
    .credential;
}

export async function revokeCloudCredential(
  credentialId: string,
): Promise<CloudCredentialMetadata> {
  const value = await credentialRequest(
    `/api/credentials/${encodeURIComponent(credentialId)}`,
    { method: 'DELETE' },
  );
  return z.object({ credential: credentialMetadataSchema }).parse(value)
    .credential;
}

async function credentialRequest(
  input: string,
  init: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(input, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new CloudCredentialApiError({ retryable: true, status: 0 });
  }

  const value = await readJson(response);
  if (!response.ok) {
    const parsed = errorSchema.safeParse(value);
    throw new CloudCredentialApiError({
      code: parsed.success ? parsed.data.code : undefined,
      message: parsed.success ? parsed.data.message : undefined,
      requestId: parsed.success ? parsed.data.request_id : null,
      retryable: parsed.success ? parsed.data.retryable : response.status >= 500,
      status: response.status,
    });
  }
  return value;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new CloudCredentialApiError({
      retryable: response.status >= 500,
      status: response.status,
    });
  }
}
