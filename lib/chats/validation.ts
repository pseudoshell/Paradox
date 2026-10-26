import { z } from 'zod';
import { createProductId, isProductId, type ProductId } from '../cloud/ids.ts';
import type {
  AppendMessageCommand,
  BranchChatRequest,
  ChatSubmissionRequest,
  ChatCursor,
  ChatMode,
  CreateChatCommand,
  ListChatsQuery,
  ListMessagesQuery,
  MessageDescriptor,
  MessageRole,
  RenameChatCommand,
  ReserveChatTurnRequest,
} from './types';

const MAX_CONTENT_BYTES = 4 * 1024 * 1024;
const MAX_DESCRIPTOR_BYTES = 64 * 1024;
const productIdSchema = z
  .string()
  .uuid()
  .refine(isProductId, { message: 'Invalid ProductId format (UUIDv7 required)' });
const modeSchema = z.enum(['chat', 'search', 'research']);
const roleSchema = z.enum(['user', 'assistant', 'system', 'tool']);
const providerSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9][a-z0-9._-]*$/);
const timestampSchema = z.string().datetime({ offset: true });
const descriptorListSchema = z.array(z.record(z.string(), z.unknown())).max(64);
export const MAX_BRANCH_MESSAGE_COUNT = 2_000;

export class ChatValidationError extends Error {
  readonly code = 'INVALID_CHAT_REQUEST';
  readonly retryable = false;
  readonly status = 400;

  constructor() {
    super('The chat request is invalid.');
    this.name = 'ChatValidationError';
  }
}

export function parseCreateChatCommand(
  value: unknown,
  chatId: ProductId,
): CreateChatCommand {
  try {
    const parsed = z.object({
      mode: modeSchema.default('chat'),
      modelId: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1).max(200).default('New Chat'),
    }).strict().parse(value);
    return {
      chatId,
      mode: parsed.mode as ChatMode,
      modelId: parsed.modelId,
      title: parsed.title,
    };
  } catch {
    throw new ChatValidationError();
  }
}

export function parseRenameChatCommand(
  value: unknown,
  chatId: ProductId,
): RenameChatCommand {
  try {
    const parsed = z.object({
      title: z.string().trim().min(1).max(200),
    }).strict().parse(value);
    return { chatId, title: parsed.title };
  } catch {
    throw new ChatValidationError();
  }
}

export function parseBranchChatRequest(
  value: unknown,
  sourceChatId: ProductId,
): BranchChatRequest {
  try {
    const parsed = z.object({
      branchAtPosition: z.union([
        z.number().int().min(0).max(MAX_BRANCH_MESSAGE_COUNT - 1),
        z.string().transform((val) => {
          const num = Number(val);
          if (!Number.isSafeInteger(num) || num < 0 || num > MAX_BRANCH_MESSAGE_COUNT - 1) {
            throw new Error('Invalid branch position');
          }
          return num;
        }),
      ]),
      branchChatId: productIdSchema.optional(),
      modelId: z.string().trim().min(1).max(200),
    }).strict().parse(value);
    const branchChatId = (parsed.branchChatId as ProductId) || createProductId();
    if (branchChatId === sourceChatId) throw new ChatValidationError();
    return {
      branchAtPosition: Number(parsed.branchAtPosition),
      branchChatId,
      modelId: parsed.modelId,
      sourceChatId,
    };
  } catch (error) {
    if (error instanceof ChatValidationError) throw error;
    throw new ChatValidationError();
  }
}


export function parseAppendMessageCommand(
  value: unknown,
  messageId: ProductId,
): AppendMessageCommand {
  try {
    const parsed = z.object({
      attachmentDescriptors: descriptorListSchema.default([]),
      chatId: productIdSchema,
      content: z.string(),
      modelId: z.string().max(200).optional().nullable(),
      role: roleSchema,
      sourceDescriptors: descriptorListSchema.default([]),
    }).strict().parse(value);
    assertByteLength(parsed.content, MAX_CONTENT_BYTES);
    const attachmentDescriptors = normalizeDescriptors(
      parsed.attachmentDescriptors,
    );
    const sourceDescriptors = normalizeDescriptors(parsed.sourceDescriptors);
    return {
      attachmentDescriptors,
      chatId: parsed.chatId as ProductId,
      content: parsed.content,
      messageId,
      ...(parsed.modelId !== undefined ? { modelId: parsed.modelId } : {}),
      role: parsed.role as MessageRole,
      sourceDescriptors,
    };
  } catch (error) {
    if (error instanceof ChatValidationError) throw error;
    throw new ChatValidationError();
  }
}

export function parseChatSubmissionRequest(
  value: unknown,
): ChatSubmissionRequest {
  try {
    const parsed = z.object({
      attachmentDescriptors: descriptorListSchema.default([]),
      chatId: productIdSchema,
      content: z.string(),
      idempotencyKey: z.string().uuid(),
      modelId: z.string().trim().min(1).max(200),
      provider: providerSchema,
    }).strict().parse(value);
    assertByteLength(parsed.content, MAX_CONTENT_BYTES);
    const attachmentDescriptors = normalizeDescriptors(
      parsed.attachmentDescriptors,
    );
    if (parsed.content.length === 0 && attachmentDescriptors.length === 0) {
      throw new ChatValidationError();
    }
    return {
      attachmentDescriptors,
      chatId: parsed.chatId as ProductId,
      content: parsed.content,
      idempotencyKey: parsed.idempotencyKey,
      modelId: parsed.modelId,
      provider: parsed.provider,
    };
  } catch (error) {
    if (error instanceof ChatValidationError) throw error;
    throw new ChatValidationError();
  }
}

export function parseReserveChatTurnRequest(
  value: unknown,
): ReserveChatTurnRequest {
  try {
    const parsed = z.object({
      attachmentDescriptors: descriptorListSchema.default([]),
      content: z.string(),
      idempotencyKey: z.string().uuid(),
      modelId: z.string().trim().min(1).max(200),
    }).strict().parse(value);
    assertByteLength(parsed.content, MAX_CONTENT_BYTES);
    const attachmentDescriptors = normalizeDescriptors(
      parsed.attachmentDescriptors,
    );
    if (parsed.content.length === 0 && attachmentDescriptors.length === 0) {
      throw new ChatValidationError();
    }
    return {
      attachmentDescriptors,
      content: parsed.content,
      idempotencyKey: parsed.idempotencyKey,
      modelId: parsed.modelId,
    };
  } catch (error) {
    if (error instanceof ChatValidationError) throw error;
    throw new ChatValidationError();
  }
}

export function parseChatId(value: unknown): ProductId {
  try {
    return productIdSchema.parse(value) as ProductId;
  } catch {
    throw new ChatValidationError();
  }
}

export function parseListChatsQuery(value: unknown): ListChatsQuery {
  try {
    const parsed = z.object({
      cursor: z.object({
        id: productIdSchema,
        updatedAt: timestampSchema,
      }).strict().nullable().default(null),
      includeArchived: z.boolean().default(false),
      limit: z.number().int().min(1).max(100).default(50),
      query: z.string().max(200).nullable().optional(),
    }).strict().parse(value);
    return {
      cursor: parsed.cursor
        ? {
            id: parsed.cursor.id as ProductId,
            updatedAt: parsed.cursor.updatedAt,
          }
        : null,
      includeArchived: parsed.includeArchived,
      limit: parsed.limit,
      ...(parsed.query ? { query: parsed.query } : {}),
    };
  } catch {
    throw new ChatValidationError();
  }
}

export function parseListMessagesQuery(value: unknown): ListMessagesQuery {
  try {
    const normalized = value && typeof value === 'object' && !Array.isArray(value)
      && !('direction' in value)
      ? { ...value, direction: 'forward' }
      : value;
    const common = {
      chatId: productIdSchema,
      limit: z.number().int().min(1).max(200).default(100),
    };
    const parsed = z.discriminatedUnion('direction', [
      z.object({
        ...common,
        afterPosition: z.number().int().min(-1).default(-1),
        direction: z.literal('forward'),
      }).strict(),
      z.object({
        ...common,
        beforePosition: z.number().int().nonnegative().nullable(),
        direction: z.literal('backward'),
      }).strict(),
    ]).parse(normalized);
    return { ...parsed, chatId: parsed.chatId as ProductId };
  } catch {
    throw new ChatValidationError();
  }
}

function normalizeDescriptors(value: Record<string, unknown>[]): MessageDescriptor[] {
  try {
    const serialized = JSON.stringify(value);
    assertByteLength(serialized, MAX_DESCRIPTOR_BYTES);
    return JSON.parse(serialized) as MessageDescriptor[];
  } catch {
    throw new ChatValidationError();
  }
}

function assertByteLength(value: string, maximum: number): void {
  if (new TextEncoder().encode(value).byteLength > maximum) {
    throw new ChatValidationError();
  }
}
