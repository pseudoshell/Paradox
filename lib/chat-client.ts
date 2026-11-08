import {
  CHAT_STREAM_PROTOCOL,
  ChatStreamDecoder,
  type ChatStreamEvent,
} from '@/lib/streaming/chat-stream-protocol';
import { isPageUnloading } from '@/lib/client-unload';
import {
  WEB_SEARCH_MODE_HEADER,
  webSearchModeFromPreference,
} from '@/lib/search/web-search-mode';
import type { ArtifactStreamEvent } from '@/lib/artifacts/stream';
import type { SharedFileDescriptor } from '@/lib/sandbox/attachments';
import type { ArtifactRequestDocument } from '@/lib/artifacts/request-context';
import type { CloudChatExecutionReference } from '@/lib/chats/execution-contract';
import {
  buildModelCredentialHeaders,
  type ModelCredentialPreference,
} from '@/lib/credentials/model-credential-preferences';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];
  pdfs?: { name: string; data: string }[];
}

// How long a single reader.read() call can stall before we treat the
// connection as silently dropped (common on iOS Safari when the tab is
// backgrounded or the screen locks mid-stream).
const READ_TIMEOUT_MS = 90_000; // 90 seconds

export const streamChatContent = async (
  messages: any[],
  model: string,
  modelCredentialPreference: ModelCredentialPreference,
  webSearchEnabled: boolean,
  researchEnabled: boolean,
  onToken: (token: string) => void,
  connectorInstallationIds?: string[],
  signal?: AbortSignal,
  onArtifactEvent?: (event: ArtifactStreamEvent) => void,
  artifactContext?: readonly ArtifactRequestDocument[],
  cloudExecution?: CloudChatExecutionReference,
  isTemporary?: boolean,
  chatId?: string,
  streamOptions?: {
    /** A file the agent shared on its computer, ready to show mid-turn. */
    onAttachmentEvent?: (attachment: SharedFileDescriptor) => void;
  },
) => {
  const endpoint = researchEnabled ? '/api/chat/research' : '/api/chat';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildModelCredentialHeaders(modelCredentialPreference),
      [WEB_SEARCH_MODE_HEADER]: webSearchModeFromPreference(webSearchEnabled),
      ...(isTemporary ? { 'x-temporary-chat': 'true' } : {}),
      // Tell any intermediate proxy/CDN not to buffer this response
      'Accept': 'text/event-stream, text/plain',
    },
    body: JSON.stringify({
      messages: messages.map(msg => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
        pdfs: msg.pdfs,
        attachments: msg.attachments,
        toolCalls: msg.toolCalls
      })),
      model,
      connectorInstallationIds: isTemporary ? [] : connectorInstallationIds,
      ...(chatId && !isTemporary ? { chatId } : {}),
      ...(artifactContext?.length ? { artifactContext } : {}),
      ...(cloudExecution && !isTemporary ? { cloudExecution } : {}),
      ...(isTemporary ? { isTemporary: true } : {}),
    }),
    // keepalive: true allows the request to outlive page navigation on some
    // browsers, but more importantly it signals to the browser not to treat
    // this as an idle background connection eligible for early teardown.
    // Note: keepalive is incompatible with streaming response bodies in some
    // browsers, so we only set it on the non-streaming initial fetch.
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const httpError = new Error(
      errorData.error || errorData.message || `API error: ${response.statusText}`,
    );
    (httpError as any).isHttpError = true;
    (httpError as any).status = response.status;
    throw httpError;
  }

  const protocol = response.headers.get('X-Paradox-Stream-Protocol');
  if (protocol !== CHAT_STREAM_PROTOCOL) {
    throw new Error('Unsupported chat stream protocol');
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Response body is null');

  const textDecoder = new TextDecoder();
  const streamDecoder = new ChatStreamDecoder();
  let serverCompletion: { messageId?: string; position?: number } | undefined;
  let isStreamDone = false;
  const dispatchEvent = (event: ChatStreamEvent) => {
    if (event.type === 'content') {
      onToken(event.content);
    } else if (event.type === 'artifact') {
      onArtifactEvent?.(event.artifact);
    } else if (event.type === 'attachment') {
      streamOptions?.onAttachmentEvent?.(event.attachment);
    } else if (event.type === 'done') {
      serverCompletion = { messageId: event.messageId, position: event.position };
      isStreamDone = true;
    } else if (event.type === 'error') {
      const streamErr = new Error(event.error);
      (streamErr as any).isStreamError = true;
      throw streamErr;
    }
  };

  // Wraps reader.read() with a timeout so that if the mobile browser silently
  // drops the connection (no error, no done=true, just hangs), we throw a
  // detectable error rather than hanging forever.
  const readWithTimeout = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reader.cancel().catch(() => {});
        reject(new Error('Stream read timeout — connection may have been dropped'));
      }, READ_TIMEOUT_MS);

      reader.read().then(
        (result) => { clearTimeout(timer); resolve(result); },
        (err) => { clearTimeout(timer); reject(err); }
      );
    });
  };

  try {
    while (true) {
      if (signal?.aborted) throw new Error('Aborted');

      const { done, value } = await readWithTimeout();
      if (done) {
        const finalText = textDecoder.decode();
        if (finalText.length > 0) {
          for (const event of streamDecoder.push(finalText)) dispatchEvent(event);
        }
        for (const event of streamDecoder.finish()) dispatchEvent(event);
        break;
      }

      const chunkText = textDecoder.decode(value, { stream: true });
      for (const event of streamDecoder.push(chunkText)) {
        dispatchEvent(event);
        if (isStreamDone) break;
      }
      if (isStreamDone) break;
    }
  } catch (err: any) {
    const isUnloading = isPageUnloading();
    // Re-throw AbortError so the caller can distinguish user-stop from errors
    const isAbort =
      signal?.aborted ||
      isUnloading ||
      err?.name === 'AbortError' || 
      err?.message === 'Aborted' || 
      String(err?.message || '').toLowerCase().includes('abort');
    if (isAbort) throw err;
    if (err?.isHttpError || err?.isStreamError) {
      console.error('Chat stream error:', err);
      throw err;
    }
    // Normal client-side stream interruption (page refresh, socket drop, etc.)
    // Log as warn rather than error to avoid polluting Next.js dev overlay or alarm monitoring
    console.warn('Chat stream disconnected on client:', err?.message || err);
    throw err;
  } finally {
    try {
      void reader.cancel().catch(() => {});
    } catch {}
  }


  return serverCompletion;
};
