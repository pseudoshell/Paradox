import 'server-only';

import { NextResponse } from 'next/server';
import {
  classifyOperationalError,
  type ClassifiedError,
  type ErrorCaptureContext,
} from './error-classifier';
import { logger } from './logger.server';

export {
  classifyOperationalError,
  type ClassifiedError,
  type ErrorCaptureContext,
};

/**
 * Captures an operational error, logs it as a structured event without leaking sensitive data,
 * and attaches workspace/actor/request correlation context.
 */
export function captureOperationalError(
  error: unknown,
  context?: ErrorCaptureContext,
): ClassifiedError {
  const classified = classifyOperationalError(error, context);

  // Client errors (401, 403, validation) are logged as warnings; internal/infrastructure errors as error
  if (classified.isClientError) {
    logger.warn(
      `Operational warning [${classified.code}]: ${classified.message}`,
      {
        actorId: context?.actorId,
        category: classified.category,
        operation: context?.operation,
        requestId: classified.requestId,
        workspaceId: context?.workspaceId,
        ...classified.metadata,
      },
    );
  } else {
    logger.error(
      `Operational failure [${classified.code}]: ${classified.message}`,
      error,
      {
        actorId: context?.actorId,
        category: classified.category,
        operation: context?.operation,
        requestId: classified.requestId,
        workspaceId: context?.workspaceId,
        ...classified.metadata,
      },
    );
  }

  return classified;
}

/**
 * Converts any caught error into a standardized, compliant Next.js JSON error response.
 */
export function toOperationalErrorResponse(
  error: unknown,
  context?: ErrorCaptureContext,
): NextResponse {
  const classified = captureOperationalError(error, context);

  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
  };

  if (classified.requestId) {
    headers['x-request-id'] = classified.requestId;
  }

  return NextResponse.json(
    {
      code: classified.code,
      error: classified.message,
      retryable: classified.retryable,
    },
    {
      headers,
      status: classified.statusCode,
    },
  );
}
