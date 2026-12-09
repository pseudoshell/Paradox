import type { ShareStatusPayload } from './types';

interface ShareApiError {
  error?: string;
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  const payload = (await response.json().catch(() => null)) as (T & ShareApiError) | null;
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? 'The sharing request failed.');
  }
  return payload as T;
}

export function shareUrlFor(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/share/${token}`;
}

export function fetchShareStatus(chatId: string): Promise<ShareStatusPayload> {
  return request<ShareStatusPayload>(`/api/chats/${encodeURIComponent(chatId)}/share`);
}

export function publishChatShare(chatId: string): Promise<ShareStatusPayload> {
  return request<ShareStatusPayload>(`/api/chats/${encodeURIComponent(chatId)}/share`, {
    method: 'POST',
  });
}

export function refreshChatShare(chatId: string): Promise<ShareStatusPayload> {
  return request<ShareStatusPayload>(`/api/chats/${encodeURIComponent(chatId)}/share`, {
    method: 'PATCH',
  });
}

export function revokeChatShare(chatId: string): Promise<ShareStatusPayload> {
  return request<ShareStatusPayload>(`/api/chats/${encodeURIComponent(chatId)}/share`, {
    method: 'DELETE',
  });
}

export function forkSharedChat(
  token: string,
  modelId?: string | null,
): Promise<{ chatId: string }> {
  return request<{ chatId: string }>(`/api/shares/${encodeURIComponent(token)}/fork`, {
    body: JSON.stringify(modelId ? { modelId } : {}),
    method: 'POST',
  });
}
