import 'server-only';

import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { LibraryRepositoryError } from './repository';
import type {
  CloudLibraryEntry,
  LibraryDeletionReceipt,
  LibraryPage,
} from './types';
import { encodeLibraryCursor, LibraryValidationError } from './validation';

const MAX_LIBRARY_JSON_BYTES = 40 * 1024;

class LibraryRequestError extends Error {
  readonly code = 'INVALID_LIBRARY_REQUEST';
  readonly status = 400;
}

class LibraryOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly status = 403;
}

export function requireLibrarySameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new LibraryOriginError('The request origin is not permitted.');
  }
}

export async function readLibraryJson(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type')
    ?.split(';', 1)[0].trim().toLowerCase();
  const declaredLength = Number(request.headers.get('content-length'));
  if (
    contentType !== 'application/json' || !request.body ||
    (Number.isFinite(declaredLength) && declaredLength > MAX_LIBRARY_JSON_BYTES)
  ) {
    throw new LibraryRequestError('The library request is invalid.');
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytesRead = 0;
  let serialized = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_LIBRARY_JSON_BYTES) {
        await reader.cancel();
        throw new LibraryRequestError('The library request is invalid.');
      }
      serialized += decoder.decode(value, { stream: true });
    }
    serialized += decoder.decode();
    return JSON.parse(serialized);
  } catch (error) {
    if (error instanceof LibraryRequestError) throw error;
    throw new LibraryRequestError('The library request is invalid.');
  } finally {
    reader.releaseLock();
  }
}

export function libraryEntryResponse(entry: CloudLibraryEntry, status = 200) {
  return apiResponse(entry, status);
}

export function libraryPageResponse(page: LibraryPage) {
  return apiResponse({
    entries: page.items,
    nextCursor: page.nextCursor ? encodeLibraryCursor(page.nextCursor) : null,
  });
}

export function libraryDeletionResponse(receipt: LibraryDeletionReceipt) {
  return apiResponse(receipt);
}

export function libraryApiErrorResponse(error: unknown): NextResponse {
  if (
    error instanceof UnauthenticatedError || error instanceof ForbiddenError ||
    error instanceof LibraryValidationError || error instanceof LibraryRequestError ||
    error instanceof LibraryOriginError
  ) {
    const status = 'status' in error ? error.status : 400;
    const code = 'code' in error ? error.code : 'INVALID_LIBRARY_REQUEST';
    return errorResponse(code, error.message, status, false);
  }
  if (error instanceof LibraryRepositoryError) {
    const status = {
      LIBRARY_CONFLICT: 409,
      LIBRARY_FORBIDDEN: 403,
      LIBRARY_INVALID_STATE: 409,
      LIBRARY_NOT_FOUND: 404,
      LIBRARY_PERSISTENCE_UNAVAILABLE: 503,
    }[error.code];
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR', 'The library operation could not be completed.', 500, true,
  );
}

function apiResponse<Body>(body: Body, status = 200): NextResponse<Body> {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
    status,
  });
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  retryable: boolean,
) {
  return apiResponse({
    code, message, request_id: crypto.randomUUID(), retryable,
  }, status);
}
