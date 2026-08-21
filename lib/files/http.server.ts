import 'server-only';

import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { FileRepositoryError } from './repository';
import { FileDownloadError, FileStorageError } from './storage';
import { FileStorageValidationError } from './storage';
import type {
  CloudFileRecord,
  FileDownloadGrant,
  FileDeletionReceipt,
  FileUploadGrant,
} from './types';
import { FileValidationError } from './validation';

const MAX_FILE_REQUEST_JSON_BYTES = 40 * 1024;

class FileRequestError extends Error {
  readonly code = 'INVALID_FILE_REQUEST';
  readonly retryable = false;
  readonly status = 400;
}

class FileOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly retryable = false;
  readonly status = 403;
}

export function requireFileSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new FileOriginError();
  }
}

export async function readFileJson(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  const declaredLength = Number(request.headers.get('content-length'));
  if (
    contentType !== 'application/json' ||
    (Number.isFinite(declaredLength) &&
      declaredLength > MAX_FILE_REQUEST_JSON_BYTES) ||
    !request.body
  ) {
    throw new FileRequestError();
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
      if (bytesRead > MAX_FILE_REQUEST_JSON_BYTES) {
        await reader.cancel();
        throw new FileRequestError();
      }
      serialized += decoder.decode(value, { stream: true });
    }
    serialized += decoder.decode();
    return JSON.parse(serialized);
  } catch (error) {
    if (error instanceof FileRequestError) throw error;
    throw new FileRequestError();
  } finally {
    reader.releaseLock();
  }
}

export function fileUploadGrantResponse(
  grant: FileUploadGrant,
): NextResponse<FileUploadGrant> {
  return NextResponse.json(grant, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
    status: 201,
  });
}

export function fileMutationResponse(
  file: CloudFileRecord,
): NextResponse<CloudFileRecord> {
  return NextResponse.json(file, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
  });
}

export function fileDownloadGrantResponse(
  grant: FileDownloadGrant,
): NextResponse<FileDownloadGrant> {
  return NextResponse.json(grant, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
  });
}

export function fileDeletionResponse(
  receipt: FileDeletionReceipt,
): NextResponse<FileDeletionReceipt> {
  return NextResponse.json(receipt, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
  });
}

export function fileApiErrorResponse(error: unknown): NextResponse {
  if (
    error instanceof UnauthenticatedError ||
    error instanceof ForbiddenError ||
    error instanceof FileOriginError ||
    error instanceof FileRequestError ||
    error instanceof FileValidationError
  ) {
    return errorResponse(
      'code' in error ? error.code : 'INVALID_FILE_REQUEST',
      error.message,
      'status' in error ? error.status : 400,
      false,
    );
  }
  if (error instanceof FileRepositoryError) {
    const status = {
      FILE_CONFLICT: 409,
      FILE_FORBIDDEN: 403,
      FILE_INVALID_STATE: 409,
      FILE_NOT_FOUND: 404,
      FILE_PERSISTENCE_UNAVAILABLE: 503,
    }[error.code];
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  if (error instanceof FileStorageError) {
    return errorResponse(error.code, error.message, 503, error.retryable);
  }
  if (error instanceof FileDownloadError) {
    return errorResponse(error.code, error.message, 409, error.retryable);
  }
  if (error instanceof FileStorageValidationError) {
    return errorResponse(error.code, error.message, 422, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR',
    'The file operation could not be completed.',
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
  return NextResponse.json(
    { code, message, request_id: crypto.randomUUID(), retryable },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
      },
      status,
    },
  );
}
