import 'server-only';

import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { ArtifactRepositoryError } from './cloud/repository';
import { ArtifactValidationError } from './cloud/validation';

const MAX_ARTIFACT_JSON_BYTES = 4 * 1024 * 1024 + 64 * 1024; // 4MB content + metadata

class ArtifactOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly retryable = false;
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'ArtifactOriginError';
  }
}

export function requireArtifactSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new ArtifactOriginError();
  }
}

export async function readArtifactJson(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    ?.toLowerCase();
  if (contentType !== 'application/json') {
    throw new ArtifactValidationError();
  }

  const reader = request.body?.getReader();
  if (!reader) {
    throw new ArtifactValidationError();
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > MAX_ARTIFACT_JSON_BYTES) {
        throw new ArtifactValidationError();
      }
      chunks.push(value);
    }
  }

  try {
    const concatenated = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      concatenated.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(concatenated);
    return JSON.parse(text);
  } catch {
    throw new ArtifactValidationError();
  }
}

export function artifactApiResponse<Body>(
  body: Body,
  status = 200,
): NextResponse<Body> {
  return NextResponse.json(body, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
    status,
  });
}

export function artifactApiErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ForbiddenError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ArtifactOriginError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ArtifactValidationError) {
    return errorResponse(
      error.code,
      error.message,
      error.status,
      error.retryable,
    );
  }
  if (error instanceof ArtifactRepositoryError) {
    const status = {
      ARTIFACT_CONFLICT: 409,
      ARTIFACT_FORBIDDEN: 403,
      ARTIFACT_INVALID_STATE: 400,
      ARTIFACT_NOT_FOUND: 404,
      ARTIFACT_PERSISTENCE_UNAVAILABLE: 503,
    }[error.code] ?? 500;
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR',
    'The artifact operation could not be completed.',
    500,
    true,
  );
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  retryable: boolean,
): NextResponse {
  return artifactApiResponse(
    {
      code,
      message,
      request_id: crypto.randomUUID(),
      retryable,
    },
    status,
  );
}
