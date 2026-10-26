'use client';

import { z } from 'zod';

const payloadSchema = z.record(z.string(), z.unknown());

export interface CloudRunEvent {
  payload: Record<string, unknown>;
  sequence: number;
  type: string;
}

export interface StreamCloudRunOptions {
  afterSequence?: number;
  onEvent(event: CloudRunEvent): void | Promise<void>;
  signal?: AbortSignal;
}

export async function streamCloudRunEvents(
  runId: string,
  options: StreamCloudRunOptions,
): Promise<number> {
  const afterSequence = options.afterSequence ?? 0;
  if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) {
    throw new CloudRunClientError(false);
  }
  const response = await fetch(
    `/api/runs/${encodeURIComponent(runId)}/stream?afterSequence=${afterSequence}`,
    {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'text/event-stream' },
      signal: options.signal,
    },
  );
  if (!response.ok || !response.body) {
    throw new CloudRunClientError(response.status >= 500);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let lastSequence = afterSequence;
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replaceAll('\r\n', '\n');
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const event = parseEventFrame(frame);
        if (!event) continue;
        if (event.sequence <= lastSequence) continue;
        if (event.sequence !== lastSequence + 1) {
          throw new CloudRunClientError(true);
        }
        await options.onEvent(event);
        lastSequence = event.sequence;
      }
      if (done) break;
    }
    if (buffer.trim() && !buffer.trimStart().startsWith(':')) {
      throw new CloudRunClientError(true);
    }
    return lastSequence;
  } catch (error: any) {
    if ((error instanceof DOMException && error.name === 'AbortError') || error?.name === 'AbortError' || error?.message === 'Aborted') throw error;
    if (error instanceof CloudRunClientError) throw error;
    throw new CloudRunClientError(true);
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}



export async function cancelCloudRun(runId: string): Promise<void> {
  const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    method: 'POST',
  });
  if (!response.ok) throw new CloudRunClientError(response.status >= 500);
}

export class CloudRunClientError extends Error {
  readonly retryable: boolean;

  constructor(retryable: boolean) {
    super('The durable run connection is unavailable.');
    this.name = 'CloudRunClientError';
    this.retryable = retryable;
  }
}

function parseEventFrame(frame: string): CloudRunEvent | null {
  if (!frame.trim() || frame.trimStart().startsWith(':')) return null;
  const lines = frame.split('\n');
  if (lines.every((line) => !line.trim() || line.startsWith('retry:'))) return null;
  const id = lines.find((line) => line.startsWith('id:'))?.slice(3).trim();
  const type = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
  const data = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!id || !/^[1-9]\d*$/.test(id) || !type || !data) {
    throw new CloudRunClientError(true);
  }
  try {
    const sequence = Number(id);
    if (!Number.isSafeInteger(sequence)) throw new Error('unsafe sequence');
    return {
      payload: payloadSchema.parse(JSON.parse(data)),
      sequence,
      type,
    };
  } catch {
    throw new CloudRunClientError(true);
  }
}
