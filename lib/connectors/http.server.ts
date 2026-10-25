import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { ConnectorRepositoryError } from './repository';
import { ConnectorValidationError } from './validation';
import { OAuthCompletionError } from './oauth-completion-repository.server';
import { OAuthClientConfigurationError } from './oauth-client-config';
import { OAuthDiscoveryError } from './oauth-discovery.server';
import { OAuthRegistrationError } from './oauth-registration.server';
import { OAuthTokenExchangeError } from './oauth-token-exchange.server';
import { OAuthTransactionError } from './oauth-transaction';
import { McpDiscoveryError } from './mcp-discovery';
import { McpExecutionError } from './mcp-execution';
import { ConnectorToolRepositoryError } from './tool-repository';
import { EgressPolicyError } from './egress-policy';

const MAX_JSON_BYTES = 70 * 1024;

class ConnectorOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'ConnectorOriginError';
  }
}

export class ConnectorRequestError extends Error {
  readonly code = 'INVALID_CONNECTOR_REQUEST';
  readonly status = 400;

  constructor() {
    super('The connector request is invalid.');
    this.name = 'ConnectorRequestError';
  }
}

export function requireConnectorSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new ConnectorOriginError();
  }
}

export async function readConnectorJson(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  const declaredLength = Number(request.headers.get('content-length'));
  if (
    contentType !== 'application/json'
    || (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES)
    || !request.body
  ) throw new ConnectorRequestError();

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let serialized = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_JSON_BYTES) {
        await reader.cancel();
        throw new ConnectorRequestError();
      }
      serialized += decoder.decode(value, { stream: true });
    }
    serialized += decoder.decode();
    return JSON.parse(serialized);
  } catch (error) {
    if (error instanceof ConnectorRequestError) throw error;
    throw new ConnectorRequestError();
  } finally {
    reader.releaseLock();
  }
}

export function connectorResponse<Body>(
  body: Body,
  status = 200,
): NextResponse<Body> {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
    status,
  });
}

export function connectorErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ForbiddenError || error instanceof ConnectorOriginError) {
    return errorResponse('FORBIDDEN', error.message, 403, false);
  }
  if (
    error instanceof ConnectorRequestError
    || error instanceof z.ZodError
    || error instanceof ConnectorValidationError
    || error instanceof EgressPolicyError
    || error instanceof McpDiscoveryError
  ) {
    return errorResponse(
      'INVALID_CONNECTOR_REQUEST',
      error instanceof McpDiscoveryError ? error.message : 'The connector request is invalid.',
      400,
      false,
    );
  }
  if (error instanceof ConnectorRepositoryError) {
    const status: Record<string, number> = {
      CONNECTOR_CONFLICT: 409,
      CONNECTOR_FORBIDDEN: 403,
      CONNECTOR_INVALID_STATE: 409,
      CONNECTOR_NOT_FOUND: 404,
      CONNECTOR_PERSISTENCE_UNAVAILABLE: 503,
    };
    return errorResponse(
      error.code,
      error.message,
      status[error.code] ?? 503,
      error.retryable,
    );
  }
  if (
    error instanceof OAuthTransactionError
    || error instanceof OAuthCompletionError
    || error instanceof OAuthClientConfigurationError
    || error instanceof OAuthDiscoveryError
    || error instanceof OAuthRegistrationError
    || error instanceof OAuthTokenExchangeError
  ) {
    const candidate = error as { code: string; message: string; retryable?: boolean };
    const status = candidate.code.includes('FORBIDDEN') ? 403
      : candidate.code.includes('INVALID') ? 400
        : candidate.code.includes('NOT_SUPPORTED') ? 409
          : candidate.retryable ? 503 : 409;
    return errorResponse(
      candidate.code,
      candidate.message,
      status,
      candidate.retryable === true,
    );
  }
  if (error instanceof ConnectorToolRepositoryError) {
    const status = {
      CONNECTOR_NOT_FOUND: 404,
      CONNECTOR_TOOL_FORBIDDEN: 403,
      CONNECTOR_TOOL_NOT_ALLOWLISTED: 409,
      CONNECTOR_TOOL_PERSISTENCE_UNAVAILABLE: 503,
      INVALID_CONNECTOR_TOOL: 400,
    }[error.code] ?? 503;
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  if (error instanceof McpExecutionError) {
    const status = {
      CONNECTOR_NOT_FOUND: 404,
      CONNECTOR_TOOL_FORBIDDEN: 403,
      CONNECTOR_TOOL_NOT_ALLOWLISTED: 409,
      INVALID_MCP_TOOL_CALL: 400,
      MCP_ARGUMENTS_SCHEMA_MISMATCH: 400,
      MCP_ARGUMENTS_TOO_COMPLEX: 400,
      MCP_ARGUMENTS_TOO_LARGE: 413,
      MCP_EXECUTION_TIMEOUT: 504,
      OAUTH_REAUTHORIZATION_REQUIRED: 409,
    }[error.code] ?? 502;
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR',
    'The connector operation could not be completed.',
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
  return connectorResponse({
    code,
    message,
    request_id: crypto.randomUUID(),
    retryable,
  }, status);
}
