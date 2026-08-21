export function mapRunErrorToStatusCode(error: unknown): number {
  if (error && typeof error === 'object') {
    if ('status' in error && typeof (error as { status: unknown }).status === 'number') {
      return (error as { status: number }).status;
    }
    if ('code' in error && typeof (error as { code: unknown }).code === 'string') {
      const code = (error as { code: string }).code;
      const statusMap: Record<string, number> = {
        INVALID_RUN_REQUEST: 400,
        RUN_CONFLICT: 409,
        RUN_FORBIDDEN: 403,
        RUN_INVALID_STATE: 422,
        RUN_NOT_FOUND: 404,
        RUN_PERSISTENCE_UNAVAILABLE: 503,
      };
      if (code in statusMap) {
        return statusMap[code];
      }
    }
  }
  return 500;
}

export function mapRunErrorToErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === 'string' && code.trim().length > 0) {
      return code;
    }
  }
  return 'INTERNAL_SERVER_ERROR';
}

export function requireSameOriginHeaders(
  requestUrl: string,
  host: string | null | undefined,
  origin: string | null | undefined,
): void {
  if (!origin || !host) {
    throw new SameOriginViolationError();
  }
  try {
    const originHost = new URL(origin).host;
    const requestHost = new URL(requestUrl).host;
    if (originHost !== host || requestHost !== host) {
      throw new SameOriginViolationError();
    }
  } catch {
    throw new SameOriginViolationError();
  }
}
export class SameOriginViolationError extends Error {
  readonly code = 'RUN_FORBIDDEN';
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'SameOriginViolationError';
  }
}
