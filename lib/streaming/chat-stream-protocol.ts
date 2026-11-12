import type { ArtifactStreamEvent } from '../artifacts/stream';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';

export const CHAT_STREAM_PROTOCOL = 'paradox-sse-json-v1';

export type ChatStreamEvent =
  | { type: 'content'; content: string; id?: string | number }
  /** The whole answer so far, replacing whatever the reader already had. */
  | { type: 'message'; content: string; id?: string | number }
  /** Liveness only: the generation behind this stream is still running. */
  | { type: 'ping'; id?: string | number }
  | { type: 'artifact'; artifact: ArtifactStreamEvent; id?: string | number }
  | { type: 'attachment'; attachment: SharedFileDescriptor; id?: string | number }
  | { type: 'done'; messageId?: string; position?: number; id?: string | number }
  | { type: 'error'; error: string; id?: string | number };

const FRAME_SEPARATOR = '\n\n';

function isArtifactStreamEvent(value: unknown): value is ArtifactStreamEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  if (typeof event.type !== 'string' || typeof event.artifactId !== 'string') return false;

  switch (event.type) {
    case 'start':
      return (
        (event.kind === 'deep-research-report' || event.kind === 'markdown-document')
        && typeof event.title === 'string'
      );
    case 'delta':
      return typeof event.delta === 'string';
    case 'complete':
      return true;
    case 'error':
      return typeof event.message === 'string';
    default:
      return false;
  }
}

function isSharedFileDescriptor(value: unknown): value is SharedFileDescriptor {
  if (!value || typeof value !== 'object') return false;
  const file = value as Record<string, unknown>;
  return (
    typeof file.fileId === 'string'
    && typeof file.name === 'string'
    && typeof file.mimeType === 'string'
    && typeof file.size === 'number'
    && Number.isFinite(file.size)
    && file.size >= 0
    && typeof file.category === 'string'
  );
}

function findFrameBoundary(buffer: string): { index: number; length: number } | null {
  const lfIndex = buffer.indexOf(FRAME_SEPARATOR);
  const crlfIndex = buffer.indexOf('\r\n\r\n');

  if (lfIndex === -1 && crlfIndex === -1) return null;
  if (crlfIndex !== -1 && (lfIndex === -1 || crlfIndex < lfIndex)) {
    return { index: crlfIndex, length: 4 };
  }
  return { index: lfIndex, length: FRAME_SEPARATOR.length };
}

export function encodeChatStreamContent(
  content: string,
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: content\ndata: ${JSON.stringify(content)}${FRAME_SEPARATOR}`;
}

/**
 * Sends the turn's whole content instead of a delta. A reader that reconnects
 * after the turn finished cannot know how much of the answer it already holds,
 * so the server states the truth rather than handing it another prefix.
 */
export function encodeChatStreamMessage(
  content: string,
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: message\ndata: ${JSON.stringify(content)}${FRAME_SEPARATOR}`;
}

export function encodeChatStreamArtifact(
  artifact: ArtifactStreamEvent,
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: artifact\ndata: ${JSON.stringify(artifact)}${FRAME_SEPARATOR}`;
}

export function encodeChatStreamAttachment(
  attachment: SharedFileDescriptor,
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: attachment\ndata: ${JSON.stringify(attachment)}${FRAME_SEPARATOR}`;
}

export function encodeChatStreamError(
  error: string,
  options?: { id?: number | string },
): string {
  const idPrefix = options?.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: error\ndata: ${JSON.stringify(error)}${FRAME_SEPARATOR}`;
}

/**
 * A frame the client can see. SSE comments keep a proxy from closing an idle
 * socket, but they never reach the reader's decoder, so a reader watching for
 * silence would count them as dead air. A ping is a real event that says the
 * stream is alive without claiming any new content.
 */
export function encodeChatStreamPing(
  options: { id?: number | string } = {},
): string {
  const idPrefix = options.id !== undefined ? `id: ${options.id}\n` : '';
  return `${idPrefix}event: ping\ndata: {}\n\n`;
}

export function encodeChatStreamComment(label: string, paddingLength = 0): string {
  return `: ${label}${' '.repeat(Math.max(0, paddingLength))}${FRAME_SEPARATOR}`;
}

function parseFrame(frame: string): ChatStreamEvent | null {
  if (frame.length === 0 || frame.startsWith(':')) return null;

  let eventType = '';
  let rawEventId: string | undefined;
  const dataLines: string[] = [];

  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) {
      eventType = line.slice('event:'.length).trim();
    } else if (line.startsWith('id:')) {
      rawEventId = line.slice('id:'.length).trim();
    } else if (line.startsWith('data:')) {
      const value = line.slice('data:'.length);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0) return null;

  const parsedId = rawEventId !== undefined
    ? (!Number.isNaN(Number(rawEventId)) ? Number(rawEventId) : rawEventId)
    : undefined;

  const parsed: unknown = JSON.parse(dataLines.join('\n'));
  if (eventType === 'content') {
    if (typeof parsed !== 'string') throw new Error('Invalid chat stream content frame');
    return { type: 'content', content: parsed, ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'message') {
    if (typeof parsed !== 'string') throw new Error('Invalid chat stream message frame');
    return { type: 'message', content: parsed, ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'ping') {
    return { type: 'ping', ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'artifact') {
    if (!isArtifactStreamEvent(parsed)) throw new Error('Invalid artifact stream frame');
    return { type: 'artifact', artifact: parsed, ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'attachment') {
    if (!isSharedFileDescriptor(parsed)) throw new Error('Invalid chat stream attachment frame');
    return { type: 'attachment', attachment: parsed, ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'done') {
    if (typeof parsed === 'object' && parsed !== null) {
      const data = parsed as Record<string, unknown>;
      return {
        type: 'done',
        messageId: typeof data.messageId === 'string' ? data.messageId : undefined,
        position: typeof data.position === 'number' ? data.position : undefined,
        ...(parsedId !== undefined ? { id: parsedId } : {}),
      };
    }
    return { type: 'done', ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  if (eventType === 'error') {
    if (typeof parsed !== 'string' && (typeof parsed !== 'object' || !parsed)) {
      throw new Error('Invalid chat stream error frame');
    }
    const message = typeof parsed === 'string' ? parsed : (parsed as any).message || 'Streaming error';
    return { type: 'error', error: message, ...(parsedId !== undefined ? { id: parsedId } : {}) };
  }
  return null;
}

export class ChatStreamDecoder {
  private buffer = '';

  push(chunk: string): ChatStreamEvent[] {
    this.buffer += chunk;
    const events: ChatStreamEvent[] = [];

    let boundary = findFrameBoundary(this.buffer);
    while (boundary !== null) {
      const frame = this.buffer.slice(0, boundary.index).replace(/\r\n/g, '\n');
      this.buffer = this.buffer.slice(boundary.index + boundary.length);

      const decoded = parseFrame(frame);
      if (decoded !== null) events.push(decoded);

      boundary = findFrameBoundary(this.buffer);
    }

    return events;
  }

  finish(): ChatStreamEvent[] {
    if (this.buffer.length === 0) return [];

    const trailingFrame = this.buffer.replace(/\r\n/g, '\n').trimEnd();
    this.buffer = '';
    if (trailingFrame.length === 0 || trailingFrame.startsWith(':')) return [];

    const decoded = parseFrame(trailingFrame);
    return decoded === null ? [] : [decoded];
  }
}
