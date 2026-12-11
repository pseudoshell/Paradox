interface AccountApiErrorPayload {
  code?: string;
  error?: string;
  retryable?: boolean;
}

export class AccountApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable: boolean) {
    super(message);
    this.name = 'AccountApiError';
    this.code = code;
    this.retryable = retryable;
  }
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  const payload = (await response.json().catch(() => null)) as (T & AccountApiErrorPayload) | null;
  if (!response.ok || !payload) {
    throw new AccountApiError(
      payload?.code ?? 'ACCOUNT_UNAVAILABLE',
      payload?.error ?? 'The request could not be completed.',
      payload?.retryable ?? true,
    );
  }
  return payload as T;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirmation: string;
}

export function changePassword(
  input: ChangePasswordInput,
): Promise<{ ok: true; otherSessionsRevoked: boolean }> {
  return request<{ ok: true; otherSessionsRevoked: boolean }>('/api/account/password', {
    body: JSON.stringify(input),
    method: 'POST',
  });
}

export function verifyCurrentPassword(currentPassword: string): Promise<{ ok: true }> {
  return request<{ ok: true }>('/api/account/password/verify', {
    body: JSON.stringify({ currentPassword }),
    method: 'POST',
  });
}

export function revokeOtherSessions(): Promise<{ ok: true }> {
  return request<{ ok: true }>('/api/account/sessions', { method: 'DELETE' });
}
