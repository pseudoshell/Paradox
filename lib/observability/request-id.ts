/**
 * Observability & Correlation ID utilities for distributed request tracing.
 */

const REQUEST_ID_HEADER = 'x-request-id';
const MAX_REQUEST_ID_LENGTH = 64;
const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_\-.:]+$/;

/**
 * Sanitizes an untrusted request ID string.
 * Rejects empty, overlong, or malicious values with illegal header characters.
 */
export function sanitizeRequestId(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_REQUEST_ID_LENGTH) return null;
  if (!REQUEST_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/**
 * Extracts and sanitizes the correlation ID from a Request or Headers instance.
 * If missing or invalid, generates a new standard UUID.
 */
export function resolveRequestId(source?: Request | Headers | null): string {
  if (!source) return crypto.randomUUID();
  const raw = source instanceof Headers
    ? source.get(REQUEST_ID_HEADER)
    : source.headers.get(REQUEST_ID_HEADER);

  return sanitizeRequestId(raw) ?? crypto.randomUUID();
}

/**
 * Attaches the standardized `x-request-id` header to a Headers or Response init dictionary.
 */
export function withRequestIdHeader(
  headers: HeadersInit | undefined,
  requestId: string,
): Headers {
  const resolved = new Headers(headers);
  const sanitized = sanitizeRequestId(requestId) ?? crypto.randomUUID();
  resolved.set(REQUEST_ID_HEADER, sanitized);
  return resolved;
}
