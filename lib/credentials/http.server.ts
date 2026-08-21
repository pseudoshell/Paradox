import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import type { ProductId } from '@/lib/cloud/ids';
import { USER_MANAGED_CREDENTIAL_PURPOSES } from './crypto';
import { CredentialVaultError } from './repository.server';

const MAX_JSON_BYTES = 70 * 1024;
const UUID_SCHEMA = z.string().uuid();
const credentialInputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  provider: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/i)
    .transform((provider) => provider.toLowerCase()),
  purpose: z.enum(USER_MANAGED_CREDENTIAL_PURPOSES),
  scopes: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  secret: z.string().min(1).refine(
    (secret) => new TextEncoder().encode(secret).byteLength <= 65_536,
    'Credential is too large.',
  ),
}).strict();
const rotationInputSchema = z.object({
  purpose: z.enum(USER_MANAGED_CREDENTIAL_PURPOSES),
  secret: z.string().min(1).refine(
    (secret) => new TextEncoder().encode(secret).byteLength <= 65_536,
    'Credential is too large.',
  ),
}).strict();

export class CredentialRequestError extends Error {
  readonly status = 400;

  constructor() {
    super('The credential request is invalid.');
    this.name = 'CredentialRequestError';
  }
}

class CredentialOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'CredentialOriginError';
  }
}

export function requireSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new CredentialOriginError();
  }
}

export async function readCredentialInput(request: Request) {
  return credentialInputSchema.parse(await readBoundedJson(request));
}

export async function readRotationInput(request: Request) {
  return rotationInputSchema.parse(await readBoundedJson(request));
}

export function parseCredentialId(value: string): ProductId {
  try {
    return UUID_SCHEMA.parse(value) as ProductId;
  } catch {
    throw new CredentialRequestError();
  }
}

export function parseCredentialLimit(value: string | null): number {
  if (value === null) {
    return 50;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new CredentialRequestError();
  }
  return parsed;
}

export function credentialResponse(
  body: unknown,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store' },
    status,
  });
}

export function credentialErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ForbiddenError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof CredentialOriginError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof CredentialRequestError || error instanceof z.ZodError) {
    return errorResponse(
      'INVALID_REQUEST',
      'The credential request is invalid.',
      400,
      false,
    );
  }
  if (error instanceof CredentialVaultError) {
    return errorResponse(error.code, error.message, 503, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR',
    'The credential operation could not be completed.',
    500,
    true,
  );
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  const declaredLength = Number(request.headers.get('content-length'));
  if (
    contentType !== 'application/json' ||
    (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES) ||
    !request.body
  ) {
    throw new CredentialRequestError();
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytesRead = 0;
  let serialized = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      bytesRead += value.byteLength;
      if (bytesRead > MAX_JSON_BYTES) {
        await reader.cancel();
        throw new CredentialRequestError();
      }
      serialized += decoder.decode(value, { stream: true });
    }
    serialized += decoder.decode();
    return JSON.parse(serialized);
  } catch (error) {
    if (error instanceof CredentialRequestError) {
      throw error;
    }
    throw new CredentialRequestError();
  } finally {
    reader.releaseLock();
  }
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  retryable: boolean,
): NextResponse {
  return credentialResponse(
    {
      code,
      message,
      request_id: crypto.randomUUID(),
      retryable,
    },
    status,
  );
}
