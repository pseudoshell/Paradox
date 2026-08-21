import { ForbiddenError } from '../auth/context.ts';
import { UnauthenticatedError } from '../auth/identity.ts';
import { isEgressPolicyError } from '../connectors/egress-policy.ts';
import { sanitizeAuditMetadata } from '../security/audit-log-sanitizer.ts';
import { RateLimitUnavailableError } from '../security/types.ts';

import { TriggerConfigurationError } from '../trigger/config.ts';
import { sanitizeRequestId } from './request-id.ts';


export type OperationalErrorCategory =
  | 'AUTHENTICATION_ERROR'
  | 'AUTHORIZATION_ERROR'
  | 'RATE_LIMIT_ERROR'
  | 'EGRESS_BLOCKED'
  | 'TRIGGER_ERROR'
  | 'VALIDATION_ERROR'
  | 'DATABASE_ERROR'
  | 'INTERNAL_SERVER_ERROR';

export interface ClassifiedError {
  category: OperationalErrorCategory;
  code: string;
  isClientError: boolean;
  message: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  retryable: boolean;
  statusCode: number;
}

export interface ErrorCaptureContext {
  actorId?: string | null;
  extra?: Record<string, unknown>;
  operation?: string;
  requestId?: string | null;
  workspaceId?: string | null;
}

/**
 * Classifies any error into a standardized operational classification with HTTP status and retryability.
 */
export function classifyOperationalError(
  error: unknown,
  context?: ErrorCaptureContext,
): ClassifiedError {
  const requestId = sanitizeRequestId(context?.requestId);

  // 1. Unauthenticated (401)
  if (error instanceof UnauthenticatedError) {
    return {
      category: 'AUTHENTICATION_ERROR',
      code: error.code || 'UNAUTHENTICATED',
      isClientError: true,
      message: error.message || 'Authentication is required.',
      requestId: requestId || undefined,
      retryable: false,
      statusCode: error.status || 401,
    };
  }

  // 2. Forbidden / Authorization (403)
  if (error instanceof ForbiddenError) {
    return {
      category: 'AUTHORIZATION_ERROR',
      code: error.code || 'FORBIDDEN',
      isClientError: true,
      message: error.message || 'Access is forbidden.',
      requestId: requestId || undefined,
      retryable: false,
      statusCode: error.status || 403,
    };
  }

  // 3. Egress Policy / SSRF blocked (403)
  if (isEgressPolicyError(error)) {
    return {
      category: 'EGRESS_BLOCKED',
      code: error.code || 'FORBIDDEN_EGRESS_TARGET',
      isClientError: true,
      message: 'The requested outbound destination is not permitted by security policy.',
      requestId: requestId || undefined,
      retryable: false,
      statusCode: 403,
    };
  }

  // 4. Rate Limit service unavailable (503)
  if (error instanceof RateLimitUnavailableError) {
    return {
      category: 'RATE_LIMIT_ERROR',
      code: error.code || 'RATE_LIMIT_UNAVAILABLE',
      isClientError: false,
      message: 'Rate limit verification is temporarily unavailable.',
      requestId: requestId || undefined,
      retryable: error.retryable,
      statusCode: error.status || 503,
    };
  }

  // 5. Trigger / Worker configuration error (503)
  if (error instanceof TriggerConfigurationError) {
    return {
      category: 'TRIGGER_ERROR',
      code: error.code || 'TRIGGER_CONFIGURATION_UNAVAILABLE',
      isClientError: false,
      message: 'Durable execution service is temporarily unavailable.',
      requestId: requestId || undefined,
      retryable: error.retryable,
      statusCode: 503,
    };
  }

  // 6. Generic Error or PostgREST/Postgres Error
  if (error instanceof Error) {
    const code = 'code' in error && typeof (error as { code: unknown }).code === 'string'
      ? (error as { code: string }).code
      : 'INTERNAL_ERROR';

    const isDb = code.startsWith('23') || code.startsWith('42') || code.startsWith('08') || code === 'PGRST';
    const cleanMessage = process.env.NODE_ENV === 'production' && !isDb
      ? 'An unexpected internal error occurred.'
      : error.message || 'An internal error occurred.';

    const sanitizedExtra = context?.extra
      ? sanitizeAuditMetadata(context.extra) as Record<string, unknown>
      : undefined;

    return {
      category: isDb ? 'DATABASE_ERROR' : 'INTERNAL_SERVER_ERROR',
      code,
      isClientError: false,
      message: cleanMessage,
      metadata: sanitizedExtra,
      requestId: requestId || undefined,
      retryable: isDb,
      statusCode: 500,
    };
  }

  // 7. Unknown non-error throw
  return {
    category: 'INTERNAL_SERVER_ERROR',
    code: 'UNKNOWN_ERROR',
    isClientError: false,
    message: 'An unknown server error occurred.',
    requestId: requestId || undefined,
    retryable: false,
    statusCode: 500,
  };
}
