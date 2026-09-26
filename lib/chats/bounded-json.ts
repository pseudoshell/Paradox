import { ChatApiRequestError } from './pagination.ts';

export const MAX_CHAT_JSON_BYTES = 4 * 1024;
export const MAX_CHAT_TURN_JSON_BYTES = 4 * 1024 * 1024 + 256 * 1024;

export async function readChatJson(request: Request): Promise<unknown> {
  return readBoundedJson(request, MAX_CHAT_JSON_BYTES);
}

export async function readChatTurnJson(request: Request): Promise<unknown> {
  return readBoundedJson(request, MAX_CHAT_TURN_JSON_BYTES);
}

export async function readBoundedJson(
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
