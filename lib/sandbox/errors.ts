/**
 * Runs on the computer fail for reasons the model can act on: the machine is
 * busy, cooling down, or gone. These are read by duck typing so the module
 * stays independent of the vendor's error classes.
 */
export type SandboxFailureCode =
  | 'computer_unavailable'
  | 'computer_busy'
  | 'computer_cooldown'
  | 'computer_missing'
  | 'computer_limit'
  | 'computer_denied';

export interface SandboxFailure {
  code: SandboxFailureCode;
  message: string;
  retryAfterSeconds: number | null;
}

const MESSAGES: Record<SandboxFailureCode, string> = {
  computer_busy: 'The computer is busy with another task. Try again in a moment.',
  computer_cooldown: 'The computer is cooling down. Try again shortly.',
  computer_denied: 'The computer refused this request.',
  computer_limit: 'This workspace has no computer capacity left. Pause or delete a machine first.',
  computer_missing: 'The computer no longer exists. A new one will be created on the next call.',
  computer_unavailable: 'The computer is not reachable right now.',
};

interface VendorErrorShape {
  code?: unknown;
  message?: unknown;
  retryAfterSeconds?: unknown;
  status?: unknown;
}

const CODES: Record<string, SandboxFailureCode> = {
  machine_cooldown: 'computer_cooldown',
  missing_api_key: 'computer_unavailable',
  malformed_key: 'computer_unavailable',
  invalid_key: 'computer_unavailable',
  expired_key: 'computer_unavailable',
  revoked_key: 'computer_unavailable',
  no_capacity: 'computer_busy',
  operation_conflict: 'computer_busy',
  not_found: 'computer_missing',
  permission_denied: 'computer_denied',
  missing_scope: 'computer_denied',
  quota_exceeded: 'computer_limit',
};

export function sandboxFailure(code: SandboxFailureCode, retryAfterSeconds: number | null = null): SandboxFailure {
  return { code, message: MESSAGES[code], retryAfterSeconds };
}

export function classifySandboxFailure(error: unknown): SandboxFailure {
  const candidate = (error ?? {}) as VendorErrorShape;
  const vendorCode = typeof candidate.code === 'string' ? candidate.code : '';
  const code = CODES[vendorCode] ?? 'computer_unavailable';
  const retryAfterSeconds = typeof candidate.retryAfterSeconds === 'number'
    && Number.isFinite(candidate.retryAfterSeconds)
    && candidate.retryAfterSeconds > 0
    ? Math.ceil(candidate.retryAfterSeconds)
    : null;
  const vendorMessage = typeof candidate.message === 'string' ? candidate.message.trim() : '';
  const message = code === 'computer_unavailable' && vendorMessage
    ? `${MESSAGES[code]} (${vendorMessage})`
    : MESSAGES[code];
  return { code, message, retryAfterSeconds };
}

export function isSandboxFailure(value: unknown): value is SandboxFailure {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { code?: unknown; message?: unknown };
  return typeof candidate.code === 'string' && typeof candidate.message === 'string';
}
