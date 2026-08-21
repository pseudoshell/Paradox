import { z } from 'zod';
import type { ProductId } from '@/lib/cloud/ids';

export const MAX_DURABLE_CHAT_OUTPUT_BYTES = 4 * 1024 * 1024;

export interface CloudChatExecutionReference {
  chatId: string;
  runId: string;
}

export interface ParsedCloudChatExecutionReference {
  chatId: ProductId;
  runId: ProductId;
}

const executionReferenceSchema = z.object({
  chatId: z.string().uuid(),
  runId: z.string().uuid(),
}).strict();

export class ChatExecutionValidationError extends Error {
  readonly code = 'INVALID_CHAT_EXECUTION';
  readonly retryable = false;
  readonly status = 400;

  constructor(message = 'The cloud chat execution request is invalid.') {
    super(message);
    this.name = 'ChatExecutionValidationError';
  }
}

export class ChatExecutionAlreadyClaimedError extends Error {
  readonly code = 'CHAT_EXECUTION_ALREADY_CLAIMED';
  readonly retryable = false;
  readonly status = 409;

  constructor() {
    super('The cloud chat execution has already been claimed.');
    this.name = 'ChatExecutionAlreadyClaimedError';
  }
}

export class ChatOutputLimitError extends Error {
  readonly code = 'CHAT_OUTPUT_LIMIT_EXCEEDED';

  constructor() {
    super('The model response exceeded the durable output limit.');
    this.name = 'ChatOutputLimitError';
  }
}

export function parseCloudChatExecutionReference(
  value: unknown,
): ParsedCloudChatExecutionReference {
  try {
    const parsed = executionReferenceSchema.parse(value);
    return {
      chatId: parsed.chatId as ProductId,
      runId: parsed.runId as ProductId,
    };
  } catch {
    throw new ChatExecutionValidationError();
  }
}

export class DurableChatOutput {
  private readonly chunks: string[] = [];
  private byteLengthValue = 0;
  private endsWithHighSurrogate = false;

  append(chunk: string): void {
    if (chunk.length === 0) return;
    let chunkBytes = 0;
    let index = 0;
    let nextEndsWithHighSurrogate = false;

    if (this.endsWithHighSurrogate) {
      if (isLowSurrogate(chunk.charCodeAt(0))) {
        // The prior dangling surrogate was counted as U+FFFD (3 bytes).
        // Completing the pair changes the combined encoding to 4 bytes.
        chunkBytes += 1;
        index = 1;
      }
    }

    while (index < chunk.length) {
      const codeUnit = chunk.charCodeAt(index);
      if (codeUnit <= 0x7f) {
        chunkBytes += 1;
      } else if (codeUnit <= 0x7ff) {
        chunkBytes += 2;
      } else if (isHighSurrogate(codeUnit)) {
        const nextCodeUnit = chunk.charCodeAt(index + 1);
        if (isLowSurrogate(nextCodeUnit)) {
          chunkBytes += 4;
          index += 1;
        } else {
          chunkBytes += 3;
          nextEndsWithHighSurrogate = index === chunk.length - 1;
        }
      } else {
        chunkBytes += 3;
      }
      index += 1;
    }

    if (this.byteLengthValue + chunkBytes > MAX_DURABLE_CHAT_OUTPUT_BYTES) {
      throw new ChatOutputLimitError();
    }
    this.chunks.push(chunk);
    this.byteLengthValue += chunkBytes;
    this.endsWithHighSurrogate = nextEndsWithHighSurrogate;
  }

  get byteLength(): number {
    return this.byteLengthValue;
  }

  toString(): string {
    return this.chunks.join('');
  }
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

export function isChatStreamInterruption(
  error: unknown,
  signal?: AbortSignal,
): boolean {
  if (signal?.aborted) return true;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && (
    error.name === 'AbortError' || error.name === 'ChatStreamInterruptedError'
  );
}
