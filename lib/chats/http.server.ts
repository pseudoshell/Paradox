import 'server-only';

import { NextResponse } from 'next/server';
import { ForbiddenError } from '@/lib/auth/context';
import { isSameOriginRequest } from '@/lib/auth/http';
import { UnauthenticatedError } from '@/lib/auth/identity';
import { ChatRepositoryError } from './repository';
import type {
  ChatRecord,
  MessageRecord,
  ChatSubmissionReceipt,
} from './types';
import { ChatValidationError } from './validation';
import { ChatApiRequestError, encodeChatCursor } from './pagination';
import { ProviderCredentialSelectionError } from '@/lib/credentials/provider-selection';
import type {
  CloudChatPage,
  CloudChatSummary,
  CloudChatMutation,
  CloudChatDeletion,
  CloudMessage,
  CloudMessagePage,
  CloudChatTurnReservation,
} from './api-contract';

const MAX_CHAT_JSON_BYTES = 4 * 1024;
const MAX_CHAT_TURN_JSON_BYTES = 4 * 1024 * 1024 + 256 * 1024;

class ChatOriginError extends Error {
  readonly code = 'FORBIDDEN';
  readonly retryable = false;
  readonly status = 403;

  constructor() {
    super('The request origin is not permitted.');
    this.name = 'ChatOriginError';
  }
}

export function requireChatSameOrigin(request: Request): void {
  if (!isSameOriginRequest(request.url, request.headers.get('origin'))) {
    throw new ChatOriginError();
  }
}

export async function readChatJson(request: Request): Promise<unknown> {
  return readBoundedJson(request, MAX_CHAT_JSON_BYTES);
}

export async function readChatTurnJson(request: Request): Promise<unknown> {
  return readBoundedJson(request, MAX_CHAT_TURN_JSON_BYTES);
}

async function readBoundedJson(
  request: Request,
  maximumBytes: number,
): Promise<unknown> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  const declaredLength = Number(request.headers.get('content-length'));
  if (
    contentType !== 'application/json' ||
    (Number.isFinite(declaredLength) && declaredLength > maximumBytes) ||
    !request.body
  ) {
    throw new ChatApiRequestError();
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytesRead = 0;
  let serialized = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maximumBytes) {
        await reader.cancel();
        throw new ChatApiRequestError();
      }
      serialized += decoder.decode(value, { stream: true });
    }
    serialized += decoder.decode();
    return JSON.parse(serialized);
  } catch (error) {
    if (error instanceof ChatApiRequestError) throw error;
    throw new ChatApiRequestError();
  } finally {
    reader.releaseLock();
  }
}

export function chatTurnReservationResponse(
  receipt: ChatSubmissionReceipt,
): NextResponse<CloudChatTurnReservation> {
  return chatApiResponse({
    createdAt: receipt.createdAt,
    initialEventId: receipt.initialEventId,
    initialEventSequence: receipt.initialEventSequence,
    outputMessageId: receipt.outputMessageId,
    outputMessagePosition: receipt.outputMessagePosition,
    replayed: receipt.replayed,
    requestMessageId: receipt.requestMessageId,
    requestMessagePosition: receipt.requestMessagePosition,
    runId: receipt.runId,
    runStatus: receipt.runStatus,
  });
}

function formatTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

function requireTimestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}

export function toCloudChatSummary(chat: ChatRecord): CloudChatSummary {
  return {
    archivedAt: formatTimestamp(chat.archivedAt),
    branchAtPosition: chat.branchAtPosition,
    createdAt: requireTimestamp(chat.createdAt),
    id: chat.id,
    mode: chat.mode,
    modelId: chat.modelId,
    parentChatId: chat.parentChatId,
    title: chat.title,
    updatedAt: requireTimestamp(chat.updatedAt),
  };
}

export function toCloudMessage(message: MessageRecord): CloudMessage {
  return {
    attachmentDescriptors: message.attachmentDescriptors,
    chatId: message.chatId,
    completedAt: formatTimestamp(message.completedAt),
    content: message.content,
    createdAt: requireTimestamp(message.createdAt),
    errorCode: message.errorCode,
    errorMessage: message.errorMessage,
    id: message.id,
    position: message.position,
    role: message.role,
    sourceDescriptors: message.sourceDescriptors,
    status: message.status,
    updatedAt: requireTimestamp(message.updatedAt),
  };
}


export function chatPageResponse(page: {
  items: ChatRecord[];
  nextCursor: { id: ChatRecord['id']; updatedAt: string } | null;
}): NextResponse<CloudChatPage> {
  return chatApiResponse({
    chats: page.items.map(toCloudChatSummary),
    nextCursor: page.nextCursor ? encodeChatCursor(page.nextCursor) : null,
  });
}

export function chatMutationResponse(
  chat: ChatRecord,
  status = 200,
): NextResponse<CloudChatMutation> {
  return chatApiResponse({ chat: toCloudChatSummary(chat) }, status);
}

export function chatDeletionResponse(
  chatId: ChatRecord['id'],
): NextResponse<CloudChatDeletion> {
  return chatApiResponse({ deletedChatId: chatId });
}

export function messagePageResponse(page: {
  items: MessageRecord[];
  nextPosition: number | null;
  previousPosition: number | null;
}): NextResponse<CloudMessagePage> {
  return chatApiResponse({
    messages: page.items.map(toCloudMessage),
    nextPosition: page.nextPosition,
    previousPosition: page.previousPosition,
  });
}

export function chatApiResponse<Body>(
  body: Body,
  status = 200,
): NextResponse<Body> {
  return NextResponse.json(body, {
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
    status,
  });
}

export function chatApiErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ForbiddenError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (error instanceof ChatOriginError) {
    return errorResponse(error.code, error.message, error.status, false);
  }
  if (
    error instanceof ChatValidationError ||
    error instanceof ChatApiRequestError ||
    error instanceof ProviderCredentialSelectionError
  ) {
    return errorResponse(
      'INVALID_CHAT_REQUEST',
      'The chat request is invalid.',
      400,
      false,
    );
  }
  if (
    error instanceof Error
    && 'code' in error
    && error.code === 'PROVIDER_CREDENTIAL_UNAVAILABLE'
  ) {
    return errorResponse(error.code, error.message, 503, false);
  }
  if (error instanceof ChatRepositoryError) {
    const status = {
      CHAT_CONFLICT: 409,
      CHAT_FORBIDDEN: 403,
      CHAT_INVALID_STATE: 409,
      CHAT_NOT_FOUND: 404,
      CHAT_PERSISTENCE_UNAVAILABLE: 503,
    }[error.code];
    return errorResponse(error.code, error.message, status, error.retryable);
  }
  return errorResponse(
    'INTERNAL_ERROR',
    'The chat operation could not be completed.',
    500,
    true,
  );
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  retryable: boolean,
): NextResponse {
  return chatApiResponse(
    {
      code,
      message,
      request_id: crypto.randomUUID(),
      retryable,
    },
    status,
  );
}
