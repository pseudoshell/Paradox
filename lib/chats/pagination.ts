import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';
import type {
  ChatCursor,
  ListChatsQuery,
  ListMessagesQuery,
} from './types';

const MAX_CURSOR_LENGTH = 512;
const CHAT_QUERY_KEYS = new Set(['cursor', 'include_archived', 'limit', 'q']);
const MESSAGE_QUERY_KEYS = new Set([
  'after_position',
  'before_position',
  'limit',
]);
const cursorPayloadSchema = z.object({
  i: z.string().uuid(),
  u: z.string().datetime({ offset: true }),
  v: z.literal(1),
}).strict();

export class ChatApiRequestError extends Error {
  readonly code = 'INVALID_CHAT_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The chat request is invalid.');
    this.name = 'ChatApiRequestError';
  }
}

export function encodeChatCursor(cursor: ChatCursor): string {
  const payload = cursorPayloadSchema.parse({
    i: cursor.id,
    u: cursor.updatedAt,
    v: 1,
  });
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeChatCursor(value: string): ChatCursor {
  try {
    if (
      value.length < 1 ||
      value.length > MAX_CURSOR_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(value)
    ) {
      throw new ChatApiRequestError();
    }
    const payload = cursorPayloadSchema.parse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    return {
      id: payload.i as ProductId,
      updatedAt: payload.u,
    };
  } catch (error) {
    if (error instanceof ChatApiRequestError) throw error;
    throw new ChatApiRequestError();
  }
}

export function parseChatListSearchParams(
  searchParams: URLSearchParams,
): ListChatsQuery {
  assertAllowedKeys(searchParams, CHAT_QUERY_KEYS);
  const cursor = readSingle(searchParams, 'cursor');
  const includeArchived = readSingle(searchParams, 'include_archived');
  const q = readSingle(searchParams, 'q');
  const query = q?.trim() ? q.trim().slice(0, 200) : null;
  return {
    cursor: cursor === null ? null : decodeChatCursor(cursor),
    includeArchived: parseBoolean(includeArchived, false),
    limit: parseInteger(readSingle(searchParams, 'limit'), 20, 1, 100),
    ...(query ? { query } : {}),
  };
}

export function parseMessageListSearchParams(
  searchParams: URLSearchParams,
  chatId: ProductId,
): ListMessagesQuery {
  assertAllowedKeys(searchParams, MESSAGE_QUERY_KEYS);
  const afterPosition = readSingle(searchParams, 'after_position');
  const beforePosition = readSingle(searchParams, 'before_position');
  if (afterPosition !== null && beforePosition !== null) {
    throw new ChatApiRequestError();
  }
  const limit = parseInteger(readSingle(searchParams, 'limit'), 100, 1, 200);
  if (beforePosition !== null) {
    return {
      beforePosition: beforePosition === 'latest'
        ? null
        : parseInteger(beforePosition, 0, 0, Number.MAX_SAFE_INTEGER),
      chatId,
      direction: 'backward',
      limit,
    };
  }
  return {
    afterPosition: parseInteger(
      afterPosition,
      -1,
      -1,
      Number.MAX_SAFE_INTEGER,
    ),
    chatId,
    direction: 'forward',
    limit,
  };
}

function assertAllowedKeys(
  searchParams: URLSearchParams,
  allowedKeys: ReadonlySet<string>,
): void {
  let hasUnknownKey = false;
  searchParams.forEach((_, key) => {
    if (!allowedKeys.has(key)) hasUnknownKey = true;
  });
  if (hasUnknownKey) throw new ChatApiRequestError();
}

function readSingle(
  searchParams: URLSearchParams,
  key: string,
): string | null {
  const values = searchParams.getAll(key);
  if (values.length > 1) throw new ChatApiRequestError();
  return values[0] ?? null;
}

function parseBoolean(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new ChatApiRequestError();
}

function parseInteger(
  value: string | null,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === null) return fallback;
  if (!/^-?\d+$/.test(value)) throw new ChatApiRequestError();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new ChatApiRequestError();
  }
  return parsed;
}
