import {
  CHAT_STREAM_PROTOCOL,
  ChatStreamDecoder,
  type ChatStreamEvent,
} from '@/lib/streaming/chat-stream-protocol';
import type { ArtifactStreamEvent } from '@/lib/artifacts/stream';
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

export interface StreamKeys {
  geminiApiKey?: string | null;
  mistralApiKey?: string | null;
  perplexityApiKey?: string | null;
  zenmuxApiKey?: string | null;
  inceptionApiKey?: string | null;
  nvidiaApiKey?: string | null;
  tavilyApiKey?: string | null;
  exaApiKey?: string | null;
  firecrawlApiKey?: string | null;
}

// How long a single reader.read() call can stall before we treat the
// connection as silently dropped (common on iOS Safari when the tab is
// backgrounded or the screen locks mid-stream).
const READ_TIMEOUT_MS = 90_000; // 90 seconds

export const streamChatContent = async (
  messages: any[],
  model: string,
  keys: StreamKeys,
  modelCredentialPreference: ModelCredentialPreference,
  searchEnabled: boolean,
  researchEnabled: boolean,
  onToken: (token: string) => void,
  connectorInstallationIds?: string[],
  signal?: AbortSignal,
  onArtifactEvent?: (event: ArtifactStreamEvent) => void,
  artifactContext?: readonly ArtifactRequestDocument[],
  cloudExecution?: CloudChatExecutionReference,
) => {
  const endpoint = researchEnabled ? '/api/chat/research' : '/api/chat';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(researchEnabled
        ? {
            'x-api-key-gemini': keys.geminiApiKey || '',
            'x-api-key-mistral': keys.mistralApiKey || '',
            'x-api-key-perplexity': keys.perplexityApiKey || '',
            'x-api-key-zenmux': keys.zenmuxApiKey || '',
            'x-api-key-inception': keys.inceptionApiKey || '',
            'x-api-key-nvidia': keys.nvidiaApiKey || '',
          }
        : buildModelCredentialHeaders(modelCredentialPreference)),
      'x-api-key-tavily': keys.tavilyApiKey || '',
      'x-api-key-exa': keys.exaApiKey || '',
      'x-api-key-firecrawl': keys.firecrawlApiKey || '',
      'x-search-enabled': searchEnabled ? 'true' : 'false',
      // Tell any intermediate proxy/CDN not to buffer this response
      'Accept': 'text/event-stream, text/plain',
    },
    body: JSON.stringify({
      messages: messages.map(msg => ({
        role: msg.role,
        content: msg.content,
        images: msg.images,
        pdfs: msg.pdfs,
        toolCalls: msg.toolCalls
      })),
      model,
      connectorInstallationIds,
      ...(artifactContext?.length ? { artifactContext } : {}),
      ...(cloudExecution ? { cloudExecution } : {}),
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
    throw new Error(
      errorData.error || errorData.message || `API error: ${response.statusText}`,
    );
  }

  const protocol = response.headers.get('X-Paradox-Stream-Protocol');
  if (protocol !== CHAT_STREAM_PROTOCOL) {
    throw new Error('Unsupported chat stream protocol');
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Response body is null');

  const textDecoder = new TextDecoder();
  const streamDecoder = new ChatStreamDecoder();
  const dispatchEvent = (event: ChatStreamEvent) => {
    if (event.type === 'content') {
      onToken(event.content);
    } else {
      onArtifactEvent?.(event.artifact);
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
      for (const event of streamDecoder.push(chunkText)) dispatchEvent(event);
    }
  } catch (err: any) {
    // Re-throw AbortError so the caller can distinguish user-stop from errors
    const isAbort = err?.name === 'AbortError' || 
      err?.message === 'Aborted' || 
      String(err?.message || '').toLowerCase().includes('abort');
    if (isAbort) throw err;
    console.error('Error reading chat stream:', err);
    throw err;
  } finally {
    try { reader.cancel(); } catch {}
  }
};
