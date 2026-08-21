import type { Json } from '../supabase/database.types.ts';

const SENSITIVE_KEYS = new Set([
  'key',
  'apikey',
  'api_key',
  'secret',
  'password',
  'token',
  'auth_token',
  'authorization',
  'cookie',
  'private_key',
  'privatekey',
]);

/**
 * Recursively redacts sensitive credential fields from audit metadata.
 */
type JsonObject = { [key: string]: Json | undefined };

export function sanitizeAuditMetadata(obj: Record<string, unknown>): JsonObject {
  const sanitized: JsonObject = {};

  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (
      SENSITIVE_KEYS.has(lowerKey) ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token') ||
      lowerKey.includes('key')
    ) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = sanitizeAuditValue(value);
    }
  }

  return sanitized;
}

function sanitizeAuditValue(value: unknown): Json {
  if (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'string'
  ) {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeAuditValue);
  }
  if (value && typeof value === 'object') {
    return sanitizeAuditMetadata(value as Record<string, unknown>);
  }
  return null;
}
