import type { RunEventRecord } from './types';

export function formatSseEvent(event: RunEventRecord): string {
  const payloadJson = JSON.stringify(event.payload);
  return `id: ${event.sequence}\nevent: ${event.type}\ndata: ${payloadJson}\n\n`;
}

export function formatSseHeartbeat(): string {
  return `: heartbeat\n\n`;
}

export function formatSseRetry(milliseconds: number): string {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 250 || milliseconds > 30_000) {
    throw new RangeError('SSE retry interval is outside its safety bounds.');
  }
  return `retry: ${milliseconds}\n\n`;
}

export class InvalidReplayCursorError extends Error {
  readonly code = 'INVALID_RUN_REQUEST';
  readonly status = 400;

  constructor() {
    super('The run replay cursor is invalid.');
    this.name = 'InvalidReplayCursorError';
  }
}

export function parseReplayCursor(
  headerValue: string | null | undefined,
  queryParam: string | null | undefined,
): number {
  const raw = headerValue?.trim() || queryParam?.trim();
  if (!raw) return 0;
  if (!/^(0|[1-9]\d*)$/.test(raw)) {
    throw new InvalidReplayCursorError();
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) throw new InvalidReplayCursorError();
  return parsed;
}
