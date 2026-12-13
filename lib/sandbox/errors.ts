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
  | 'computer_denied'
  | 'computer_key_missing'
  | 'computer_key_invalid'
  | 'computer_quota'
  | 'computer_account_blocked';

export interface SandboxFailure {
  code: SandboxFailureCode;
  message: string;
  retryAfterSeconds: number | null;
}

const MESSAGES: Record<SandboxFailureCode, string> = {
  computer_busy: 'The computer is busy with another task. Try again in a moment.',
  computer_cooldown: 'The computer is cooling down. Try again shortly.',
  computer_denied: 'The computer refused this request.',
  computer_key_invalid: 'The Instabox key saved for this workspace was rejected. Update it in Settings, then try again.',
  computer_key_missing: 'No computer is connected. Add an Instabox key in Settings to use one.',
  computer_limit: 'This workspace has no computer capacity left. Pause or delete a machine first.',
  computer_missing: 'The computer no longer exists. A new one will be created on the next call.',
  computer_account_blocked: 'Your Instabox account cannot start a machine right now.',
  computer_quota: 'The Instabox plan behind this key has no machine free right now. Free one on Instabox or upgrade the plan.',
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
  missing_api_key: 'computer_key_missing',
  malformed_key: 'computer_key_invalid',
  invalid_key: 'computer_key_invalid',
  expired_key: 'computer_key_invalid',
  revoked_key: 'computer_key_invalid',
  no_capacity: 'computer_busy',
  operation_conflict: 'computer_busy',
  not_found: 'computer_missing',
  permission_denied: 'computer_denied',
  missing_scope: 'computer_denied',
  quota_exceeded: 'computer_quota',
  template_limit: 'computer_quota',
  template_not_allowed: 'computer_quota',
  template_job_only: 'computer_quota',
  spec_not_allowed: 'computer_quota',
  early_allowance_ended: 'computer_account_blocked',
  spend_limit_reached: 'computer_account_blocked',
  credit_exhausted: 'computer_account_blocked',
  subscription_required: 'computer_account_blocked',
  payment_method_required: 'computer_account_blocked',
  payment_failed: 'computer_account_blocked',
  invite_required: 'computer_account_blocked',
  account_disabled: 'computer_account_blocked',
};

/**
 * Codes whose vendor message says what to fix, in the vendor's own words. The
 * message is passed through so the reader sees the exact step Instabox asks for
 * (add a card, redeem an invite, wait for the month) rather than a guess.
 */
const VERBATIM_CODES = new Set([
  'credit_exhausted',
  'early_allowance_ended',
  'spend_limit_reached',
  'payment_method_required',
  'payment_failed',
  'subscription_required',
  'invite_required',
  'account_disabled',
  'quota_exceeded',
]);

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
  const keepVendorMessage = vendorMessage
    && (code === 'computer_unavailable' || VERBATIM_CODES.has(vendorCode));
  const message = keepVendorMessage ? `${MESSAGES[code]} (${vendorMessage})` : MESSAGES[code];
  if (vendorCode) {
    // The chat shows the readable failure; the log keeps the vendor's own code
    // and words, which is the only place the real cause is ever written down.
    console.warn('[COMPUTER] Sandbox failure:', vendorCode, vendorMessage || '(no message)');
  }
  return { code, message, retryAfterSeconds };
}

export function isSandboxFailure(value: unknown): value is SandboxFailure {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { code?: unknown; message?: unknown };
  return typeof candidate.code === 'string' && typeof candidate.message === 'string';
}
