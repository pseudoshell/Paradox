import 'server-only';

import {
  formatStructuredLog,
  isLevelEnabled,
  type LogContext,
  type LogLevel,
  type StructuredLogEntry,
} from './logger-format';

function emitLog(entry: StructuredLogEntry): void {
  const line = JSON.stringify(entry);
  if (entry.level === 'error') {
    console.error(line);
  } else if (entry.level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug(message: string, context?: LogContext): void {
    if (!isLevelEnabled('debug')) return;
    emitLog(formatStructuredLog('debug', message, context));
  },

  info(message: string, context?: LogContext): void {
    if (!isLevelEnabled('info')) return;
    emitLog(formatStructuredLog('info', message, context));
  },

  warn(message: string, context?: LogContext, error?: unknown): void {
    if (!isLevelEnabled('warn')) return;
    emitLog(formatStructuredLog('warn', message, context, error));
  },

  error(message: string, error?: unknown, context?: LogContext): void {
    if (!isLevelEnabled('error')) return;
    emitLog(formatStructuredLog('error', message, context, error));
  },
};

export interface OperationTimer {
  done(message?: string, extraContext?: LogContext): void;
  fail(error: unknown, message?: string, extraContext?: LogContext): void;
}

/**
 * Starts a high-resolution performance timer for measuring operation duration.
 */
export function startOperationTimer(
  operationName: string,
  initialContext?: LogContext,
): OperationTimer {
  const startTime = performance.now();

  return {
    done(message = `${operationName} succeeded`, extraContext?: LogContext) {
      const durationMs = performance.now() - startTime;
      const combined = { ...initialContext, ...extraContext };
      if (isLevelEnabled('info')) {
        emitLog(formatStructuredLog('info', message, combined, undefined, durationMs));
      }
    },

    fail(error: unknown, message = `${operationName} failed`, extraContext?: LogContext) {
      const durationMs = performance.now() - startTime;
      const combined = { ...initialContext, ...extraContext };
      if (isLevelEnabled('error')) {
        emitLog(formatStructuredLog('error', message, combined, error, durationMs));
      }
    },
  };
}
