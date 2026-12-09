export type SharingErrorCode =
  | 'SHARE_CONFLICT'
  | 'SHARE_FORBIDDEN'
  | 'SHARE_INVALID_REQUEST'
  | 'SHARE_NOT_FOUND'
  | 'SHARE_UNAVAILABLE';

export class SharingError extends Error {
  readonly code: SharingErrorCode;
  readonly retryable: boolean;
  readonly status: number;

  constructor(code: SharingErrorCode, message: string, status: number, retryable = false) {
    super(message);
    this.code = code;
    this.name = 'SharingError';
    this.retryable = retryable;
    this.status = status;
  }
}

export class ShareNotFoundError extends SharingError {
  constructor() {
    super('SHARE_NOT_FOUND', 'This shared chat is no longer available.', 404);
    this.name = 'ShareNotFoundError';
  }
}

export class ShareForbiddenError extends SharingError {
  constructor() {
    super('SHARE_FORBIDDEN', 'Only the owner of a chat can publish it.', 403);
    this.name = 'ShareForbiddenError';
  }
}

export class ShareConflictError extends SharingError {
  constructor(message = 'The shared chat is already in the requested state.') {
    super('SHARE_CONFLICT', message, 409);
    this.name = 'ShareConflictError';
  }
}

export class SharingValidationError extends SharingError {
  constructor(message = 'The sharing request is invalid.') {
    super('SHARE_INVALID_REQUEST', message, 400);
    this.name = 'SharingValidationError';
  }
}

export class SharingUnavailableError extends SharingError {
  constructor() {
    super('SHARE_UNAVAILABLE', 'Sharing is temporarily unavailable.', 503, true);
    this.name = 'SharingUnavailableError';
  }
}
