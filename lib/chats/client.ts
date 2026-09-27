import {
  cloudChatApiErrorSchema,
  cloudChatDeletionSchema,
  cloudChatMutationSchema,
  cloudChatPageSchema,
  cloudMessagePageSchema,
  cloudChatTurnReservationSchema,
  type CloudChatPage,
  type CloudMessagePage,
} from './api-contract';
import {
  buildModelCredentialHeaders,
  type ModelCredentialPreference,
} from '@/lib/credentials/model-credential-preferences';

export interface ListCloudChatsOptions {
  cursor?: string | null;
  includeArchived?: boolean;
  limit?: number;
  query?: string;
  signal?: AbortSignal;
}

interface ListCloudMessagesOptionsBase {
  limit?: number;
  signal?: AbortSignal;
}

export type ListCloudMessagesOptions = ListCloudMessagesOptionsBase & (
  | { afterPosition?: number; beforePosition?: never }
  | { afterPosition?: never; beforePosition: number | 'latest' }
);

export interface CreateCloudChatInput {
  mode?: 'chat' | 'research' | 'search';
  modelId: string;
  title?: string;
}

export interface ReserveCloudChatTurnInput {
  attachmentDescriptors?: Record<string, unknown>[];
  content: string;
  idempotencyKey: string;
  modelId: string;
}

export interface BranchCloudChatInput {
  branchAtPosition: number;
  branchChatId: string;
  modelId: string;
}

export class CloudChatApiError extends Error {
  readonly code: string;
  readonly requestId: string | null;
  readonly retryable: boolean;
  readonly status: number;

  constructor({
    code = 'CHAT_REQUEST_FAILED',
    message = 'The chat operation could not be completed.',
    requestId = null,
    retryable = false,
    status,
  }: {
    code?: string;
    message?: string;
    requestId?: string | null;
    retryable?: boolean;
    status: number;
  }) {
    super(message);
    this.name = 'CloudChatApiError';
    this.code = code;
    this.requestId = requestId;
    this.retryable = retryable;
    this.status = status;
  }
}

export async function listCloudChats(
  options: ListCloudChatsOptions = {},
): Promise<CloudChatPage> {
  const searchParams = new URLSearchParams();
  if (options.cursor) searchParams.set('cursor', options.cursor);
  if (options.includeArchived !== undefined) {
    searchParams.set('include_archived', String(options.includeArchived));
  }
  if (options.limit !== undefined) {
    searchParams.set('limit', String(options.limit));
  }
  if (options.query) {
    searchParams.set('q', options.query.trim());
  }
  const query = searchParams.size > 0 ? `?${searchParams}` : '';
  const value = await chatRequest(`/api/chats${query}`, {
    method: 'GET',
    signal: options.signal,
  });
  return cloudChatPageSchema.parse(value);
}

export async function listCloudMessages(
  chatId: string,
  options: ListCloudMessagesOptions = {},
): Promise<CloudMessagePage> {
  const searchParams = new URLSearchParams();
  if (options.afterPosition !== undefined) {
    searchParams.set('after_position', String(options.afterPosition));
  }
  if (options.beforePosition !== undefined) {
    searchParams.set('before_position', String(options.beforePosition));
  }
  if (options.limit !== undefined) {
    searchParams.set('limit', String(options.limit));
  }
  const query = searchParams.size > 0 ? `?${searchParams}` : '';
  const value = await chatRequest(
    `/api/chats/${encodeURIComponent(chatId)}/messages${query}`,
    { method: 'GET', signal: options.signal },
  );
  return cloudMessagePageSchema.parse(value);
}

export async function createCloudChat(input: CreateCloudChatInput) {
  const value = await chatRequest('/api/chats', {
    body: JSON.stringify(input),
    method: 'POST',
  });
  return cloudChatMutationSchema.parse(value).chat;
}

export async function renameCloudChat(chatId: string, title: string) {
  const value = await chatRequest(`/api/chats/${encodeURIComponent(chatId)}`, {
    body: JSON.stringify({ title }),
    method: 'PATCH',
  });
  return cloudChatMutationSchema.parse(value).chat;
}

export async function deleteCloudChat(chatId: string): Promise<string> {
  const value = await chatRequest(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: 'DELETE',
  });
  return cloudChatDeletionSchema.parse(value).deletedChatId;
}

export interface AppendCloudMessageInput {
  attachmentDescriptors?: Record<string, unknown>[];
  content: string;
  modelId?: string | null;
  role: 'assistant' | 'system' | 'user';
  sourceDescriptors?: Record<string, unknown>[];
}

export async function appendCloudMessage(
  chatId: string,
  input: AppendCloudMessageInput,
) {
  const value = await chatRequest(
    `/api/chats/${encodeURIComponent(chatId)}/messages`,
    {
      body: JSON.stringify(input),
      method: 'POST',
    },
  );
  return value;
}


export async function reserveCloudChatTurn(
  chatId: string,
  input: ReserveCloudChatTurnInput,
  signal?: AbortSignal,
) {
  const value = await chatRequest(
    `/api/chats/${encodeURIComponent(chatId)}/turns`,
    {
      body: JSON.stringify(input),
      method: 'POST',
      signal,
    },
  );
  return cloudChatTurnReservationSchema.parse(value);
}

export async function reserveCloudResearchTurn(
  chatId: string,
  input: ReserveCloudChatTurnInput,
  credential: ModelCredentialPreference,
  signal?: AbortSignal,
) {
  const value = await chatRequest(
    `/api/chats/${encodeURIComponent(chatId)}/turns?operation=research`,
    {
      body: JSON.stringify(input),
      headers: buildModelCredentialHeaders(credential),
      method: 'POST',
      signal,
    },
  );
  return cloudChatTurnReservationSchema.parse(value);
}

export async function branchCloudChat(
  sourceChatId: string,
  input: BranchCloudChatInput,
) {
  const value = await chatRequest(
    `/api/chats/${encodeURIComponent(sourceChatId)}/branches`,
    {
      body: JSON.stringify(input),
      method: 'POST',
    },
  );
  return cloudChatMutationSchema.parse(value).chat;
}

async function chatRequest(
  input: string,
  init: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(input, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new CloudChatApiError({ retryable: true, status: 0 });
  }

  const value = await readJson(response);
  if (!response.ok) {
    const parsed = cloudChatApiErrorSchema.safeParse(value);
    throw new CloudChatApiError({
      code: parsed.success ? parsed.data.code : undefined,
      message: parsed.success ? parsed.data.message : undefined,
      requestId: parsed.success ? parsed.data.request_id : null,
      retryable: parsed.success ? parsed.data.retryable : response.status >= 500,
      status: response.status,
    });
  }
  return value;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new CloudChatApiError({
      retryable: response.status >= 500,
      status: response.status,
    });
  }
}
