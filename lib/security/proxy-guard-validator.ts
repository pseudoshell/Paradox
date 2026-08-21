export class ProxyGuardError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProxyGuardError';
    this.code = code;
  }
}

export interface ProxyGuardOptions {
  allowedContentTypes?: string[];
  allowLocalhost?: boolean;
  maxResponseSizeBytes?: number;
}

const DEFAULT_MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const DEFAULT_ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];

/**
 * Validates proxy response content-type and size boundaries before streaming to client.
 */
export function validateProxyResponseHeaders(
  contentTypeHeader: string | null,
  contentLengthHeader: string | null,
  options: ProxyGuardOptions = {},
): { contentType: string; contentLength?: number } {
  const allowedTypes = options.allowedContentTypes || DEFAULT_ALLOWED_IMAGE_TYPES;
  const maxSizeBytes = options.maxResponseSizeBytes || DEFAULT_MAX_SIZE_BYTES;

  if (!contentTypeHeader) {
    throw new ProxyGuardError('INVALID_PROXY_RESPONSE', 'Missing proxy response Content-Type header');
  }

  const cleanContentType = contentTypeHeader.split(';')[0].trim().toLowerCase();
  const isTypeAllowed = allowedTypes.some((type) => cleanContentType === type.toLowerCase());

  if (!isTypeAllowed) {
    throw new ProxyGuardError(
      'UNSUPPORTED_CONTENT_TYPE',
      `Proxy target returned unsupported content type: ${cleanContentType}`,
    );
  }

  if (contentLengthHeader) {
    const size = parseInt(contentLengthHeader, 10);
    if (!isNaN(size) && size > maxSizeBytes) {
      throw new ProxyGuardError(
        'RESPONSE_TOO_LARGE',
        `Proxy response size (${size} bytes) exceeds maximum limit (${maxSizeBytes} bytes)`,
      );
    }
    return { contentLength: size, contentType: cleanContentType };
  }

  return { contentType: cleanContentType };
}
