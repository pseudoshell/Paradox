import { sanitizeAuditMetadata } from '../security/audit-log-sanitizer.ts';
import { sanitizeRequestId } from './request-id.ts';


export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export const LOG_LEVEL_SEVERITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const DEFAULT_SERVICE_NAME = 'paradox-web';

export interface LogContext {
  requestId?: string | null;
  workspaceId?: string | null;
  actorId?: string | null;
  service?: string;
  [key: string]: unknown;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  message: string;
  requestId?: string;
  workspaceId?: string;
  actorId?: string;
  durationMs?: number;
  metadata?: Record<string, unknown>;
  error?: {
    name: string;
    message: string;
    code?: string;
    stack?: string;
  };
}

/**
 * Resolves the configured minimum log level from environment or defaults.
 */
export function getMinimumLogLevel(envLevel = process.env.LOG_LEVEL): LogLevel {
  const normalized = envLevel?.toLowerCase().trim();
  if (normalized === 'debug' || normalized === 'info' || normalized === 'warn' || normalized === 'error') {
    return normalized;
  }
  return process.env.NODE_ENV === 'development' ? 'debug' : 'info';
}

/**
 * Checks whether a given log level meets or exceeds the minimum severity threshold.
 */
export function isLevelEnabled(level: LogLevel, minLevel: LogLevel = getMinimumLogLevel()): boolean {
  return LOG_LEVEL_SEVERITY[level] >= LOG_LEVEL_SEVERITY[minLevel];
}

/**
 * Serializes an error object into a bounded, secret-free structure.
 */
export function formatErrorForLog(error: unknown): StructuredLogEntry['error'] | undefined {
  if (!error) return undefined;
  if (error instanceof Error) {
    const code = 'code' in error && typeof (error as { code: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;

    return {
      name: error.name || 'Error',
      message: error.message || 'Unknown error',
      code,
      stack: process.env.NODE_ENV === 'production' ? undefined : error.stack?.slice(0, 2000),
    };
  }
  return {
    name: 'UnknownError',
    message: String(error),
  };
}

/**
 * Formats and sanitizes a structured log entry into a standard single-line JSON string.
 */
export function formatStructuredLog(
  level: LogLevel,
  message: string,
  context?: LogContext,
  error?: unknown,
  durationMs?: number,
): StructuredLogEntry {
  const {
    requestId,
    workspaceId,
    actorId,
    service,
    ...extra
  } = context ?? {};

  const cleanRequestId = sanitizeRequestId(requestId);
  const cleanMetadata = Object.keys(extra).length > 0
    ? sanitizeAuditMetadata(extra as Record<string, unknown>)
    : undefined;

  const entry: StructuredLogEntry = {
    timestamp: new Date().toISOString(),
    level,
    service: service || DEFAULT_SERVICE_NAME,
    message,
  };

  if (cleanRequestId) entry.requestId = cleanRequestId;
  if (workspaceId && typeof workspaceId === 'string') entry.workspaceId = workspaceId;
  if (actorId && typeof actorId === 'string') entry.actorId = actorId;
  if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
    entry.durationMs = Math.round(durationMs * 100) / 100;
  }
  if (cleanMetadata && Object.keys(cleanMetadata).length > 0) {
    entry.metadata = cleanMetadata as Record<string, unknown>;
  }

  const serializedError = formatErrorForLog(error);
  if (serializedError) {
    entry.error = serializedError;
  }

  return entry;
}
