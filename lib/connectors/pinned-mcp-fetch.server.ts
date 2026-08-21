import * as http from 'node:http';
import * as https from 'node:https';
import { isIP } from 'node:net';
import {
  createPinnedLookup,
  EgressPolicyError,
  resolveMcpEgressTarget,
  validateMcpEndpointUrl,
  type EgressLookup,
  type ResolvedEgressTarget,
} from './egress-policy.ts';

const DEFAULT_MAX_REQUEST_BYTES = 64 * 1024;
const DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const RESPONSE_CONTENT_TYPES = new Set([
  'application/json',
  'text/event-stream',
]);
const EMPTY_ACKNOWLEDGEMENT_STATUSES = new Set([202, 204]);

interface PinnedMcpRequest {
  body: string | null;
  headers: Record<string, string>;
  method: 'GET' | 'POST';
}

interface PinnedMcpRawResponse {
  body: Uint8Array;
  headers: Record<string, string>;
  status: number;
}

type PinnedMcpRequestTarget = (
  target: ResolvedEgressTarget,
  request: PinnedMcpRequest,
  limits: { maxResponseBytes: number; timeoutMs: number },
  signal?: AbortSignal,
) => Promise<PinnedMcpRawResponse>;

export interface PinnedMcpFetchOptions {
  acceptAuthChallenge?: boolean;
  accessToken?: string | null;
  allowLocalhost?: boolean;
  lookup?: EgressLookup;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
  requestTarget?: PinnedMcpRequestTarget;
  timeoutMs?: number;
}

export type McpFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/**
 * Produces a fetch-compatible MCP transport that can reach only one validated
 * endpoint. DNS is revalidated and pinned for every network request, redirects
 * are refused, and only MCP protocol headers cross the trust boundary.
 */
export function createPinnedMcpFetch(
  endpointUrl: string,
  options: PinnedMcpFetchOptions,
): McpFetch {
  const endpoint = validateMcpEndpointUrl(endpointUrl, {
    allowLocalhost: options.allowLocalhost,
  });
  const accessToken = options.accessToken === null || options.accessToken === undefined
    ? null
    : parseAccessToken(options.accessToken);
  const maxRequestBytes = boundedInteger(
    options.maxRequestBytes,
    DEFAULT_MAX_REQUEST_BYTES,
    1,
    DEFAULT_MAX_REQUEST_BYTES,
  );
  const maxResponseBytes = boundedInteger(
    options.maxResponseBytes,
    DEFAULT_MAX_RESPONSE_BYTES,
    1,
    4 * DEFAULT_MAX_RESPONSE_BYTES,
  );
  const timeoutMs = boundedInteger(
    options.timeoutMs,
    DEFAULT_TIMEOUT_MS,
    250,
    60_000,
  );
  const requestTarget = options.requestTarget ?? requestPinnedMcpTarget;

  return async (input, init = {}) => {
    const requestUrl = parseRequestUrl(input);
    if (requestUrl.toString() !== endpoint.toString()) {
      throw new EgressPolicyError(
        'MCP_ENDPOINT_SUBSTITUTION_REJECTED',
        'The MCP request target does not match the authorized connector endpoint.',
      );
    }

    const method = parseMethod(input, init);
    const inboundHeaders = mergeHeaders(input, init);

    // A one-shot executor does not need an unsolicited server event stream.
    // Resumption GETs remain available when the SDK supplies Last-Event-ID.
    if (method === 'GET' && !inboundHeaders.has('last-event-id')) {
      return new Response(null, { status: 405 });
    }
    if (method !== 'GET' && method !== 'POST') {
      return new Response(null, { status: 405 });
    }

    const suppliedAuthorization = inboundHeaders.get('authorization');
    const authorization = accessToken === null ? null : `Bearer ${accessToken}`;
    if (suppliedAuthorization && suppliedAuthorization !== authorization) {
      throw new EgressPolicyError(
        'MCP_AUTHORIZATION_SUBSTITUTION_REJECTED',
        'The MCP authorization header is invalid.',
      );
    }

    const body = await readBody(input, init);
    if (Buffer.byteLength(body ?? '', 'utf8') > maxRequestBytes) {
      throw new EgressPolicyError(
        'MCP_REQUEST_TOO_LARGE',
        'The MCP request exceeds the size limit.',
      );
    }
    const headers = buildOutboundHeaders(
      inboundHeaders,
      authorization,
      body,
    );
    const target = await resolveMcpEgressTarget(endpoint.toString(), {
      allowLocalhost: options.allowLocalhost,
      lookup: options.lookup,
    });
    const response = await requestTarget(
      target,
      { body, headers, method },
      { maxResponseBytes, timeoutMs },
      init.signal ?? undefined,
    );
    if (REDIRECT_STATUSES.has(response.status)) {
      throw new EgressPolicyError(
        'EGRESS_REDIRECT_REJECTED',
        'The MCP endpoint must not redirect authenticated requests.',
      );
    }
    assertAcceptableMcpResponse(
      response,
      maxResponseBytes,
      options.acceptAuthChallenge === true,
    );

    return new Response(
      response.body.byteLength === 0 ? null : response.body,
      { headers: response.headers, status: response.status },
    );
  };
}

async function requestPinnedMcpTarget(
  target: ResolvedEgressTarget,
  pinnedRequest: PinnedMcpRequest,
  limits: { maxResponseBytes: number; timeoutMs: number },
  signal?: AbortSignal,
): Promise<PinnedMcpRawResponse> {
  const client = target.url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (
      callback: () => void,
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      signal?.removeEventListener('abort', abort);
      callback();
    };
    const lookup = createPinnedLookup(target.address, target.family);
    const request = client.request(target.url, {
      headers: pinnedRequest.headers,
      lookup,
      method: pinnedRequest.method,
      servername: isIP(stripIpv6Brackets(target.url.hostname)) === 0
        ? target.url.hostname
        : undefined,
    }, (response) => {
      const status = response.statusCode ?? 0;
      if (REDIRECT_STATUSES.has(status)) {
        response.resume();
        finish(() => resolve({ body: new Uint8Array(), headers: {}, status }));
        return;
      }

      const responseHeaders = selectResponseHeaders(response.headers);
      const declaredLength = Number(response.headers['content-length'] ?? 0);
      if (
        Number.isFinite(declaredLength)
        && declaredLength > limits.maxResponseBytes
      ) {
        response.destroy();
        finish(() => reject(new EgressPolicyError(
          'EGRESS_RESPONSE_REJECTED',
          'The MCP response is not acceptable.',
        )));
        return;
      }

      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limits.maxResponseBytes) {
          response.destroy(new EgressPolicyError(
            'EGRESS_RESPONSE_TOO_LARGE',
            'The MCP response exceeds the size limit.',
          ));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => finish(() => resolve({
        body: Buffer.concat(chunks),
        headers: responseHeaders,
        status,
      })));
      response.on('error', (error) => finish(() => reject(error)));
    });
    const abort = () => request.destroy(abortError());
    const deadline = setTimeout(() => request.destroy(new EgressPolicyError(
      'EGRESS_TIMEOUT',
      'The MCP request timed out.',
    )), limits.timeoutMs);
    request.setTimeout(limits.timeoutMs, () => request.destroy(
      new EgressPolicyError('EGRESS_TIMEOUT', 'The MCP request timed out.'),
    ));
    request.on('error', (error) => finish(() => reject(
      error instanceof EgressPolicyError || error.name === 'AbortError'
        ? error
        : new EgressPolicyError(
          'EGRESS_UNAVAILABLE',
          'The MCP endpoint is unavailable.',
        ),
    )));
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    request.end(pinnedRequest.body);
  });
}

function buildOutboundHeaders(
  inbound: Headers,
  authorization: string | null,
  body: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    accept: boundedHeader(inbound.get('accept') ?? 'application/json, text/event-stream'),
    'user-agent': 'Paradox-MCP/1.0',
  };
  if (authorization !== null) headers.authorization = authorization;
  for (const name of [
    'content-type',
    'last-event-id',
    'mcp-protocol-version',
    'mcp-session-id',
  ]) {
    const value = inbound.get(name);
    if (value) headers[name] = boundedHeader(value);
  }
  if (body !== null) {
    headers['content-length'] = String(Buffer.byteLength(body, 'utf8'));
    headers['content-type'] ??= 'application/json';
  }
  return headers;
}

function selectResponseHeaders(
  headers: http.IncomingHttpHeaders,
): Record<string, string> {
  const selected: Record<string, string> = {};
  for (const name of [
    'content-type',
    'mcp-session-id',
    'retry-after',
    'www-authenticate',
  ]) {
    const value = headers[name];
    if (typeof value === 'string') selected[name] = boundedHeader(value);
  }
  return selected;
}

function mergeHeaders(
  input: string | URL | Request,
  init: RequestInit,
): Headers {
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return headers;
}

async function readBody(
  input: string | URL | Request,
  init: RequestInit,
): Promise<string | null> {
  if (init.body !== undefined && init.body !== null) {
    if (typeof init.body !== 'string') throw invalidRequest();
    return init.body;
  }
  if (input instanceof Request && input.body !== null) {
    return input.clone().text();
  }
  return null;
}

function parseRequestUrl(input: string | URL | Request): URL {
  try {
    return new URL(input instanceof Request ? input.url : input.toString());
  } catch {
    throw invalidRequest();
  }
}

function parseMethod(
  input: string | URL | Request,
  init: RequestInit,
): string {
  return String(init.method ?? (input instanceof Request ? input.method : 'GET'))
    .toUpperCase();
}

function parseAccessToken(value: string): string {
  if (
    typeof value !== 'string'
    || value.length < 1
    || value.length > 32_768
    || /[\u0000-\u001f\u007f\s]/.test(value)
  ) {
    throw new EgressPolicyError(
      'INVALID_MCP_CREDENTIAL',
      'The MCP credential is invalid.',
    );
  }
  return value;
}

function boundedHeader(value: string): string {
  if (
    value.length > 16_384
    || /[\r\n\u0000]/.test(value)
  ) throw invalidRequest();
  return value;
}

function isAllowedContentType(value: string): boolean {
  return RESPONSE_CONTENT_TYPES.has(value) || value.endsWith('+json');
}

function assertAcceptableMcpResponse(
  response: PinnedMcpRawResponse,
  maxResponseBytes: number,
  acceptAuthChallenge: boolean,
): void {
  if (response.body.byteLength > maxResponseBytes) {
    throw new EgressPolicyError(
      'EGRESS_RESPONSE_TOO_LARGE',
      'The MCP response exceeds the size limit.',
    );
  }
  const contentType = response.headers['content-type']
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (
    acceptAuthChallenge
    && (response.status === 401 || response.status === 403)
  ) return;
  if (
    contentType
    && !isAllowedContentType(contentType)
    && !(
      response.body.byteLength === 0
      && EMPTY_ACKNOWLEDGEMENT_STATUSES.has(response.status)
    )
  ) {
    throw new EgressPolicyError(
      'EGRESS_RESPONSE_REJECTED',
      'The MCP response is not acceptable.',
    );
  }
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < minimum || resolved > maximum) {
    throw new EgressPolicyError(
      'INVALID_EGRESS_LIMIT',
      'The MCP egress limit is invalid.',
    );
  }
  return resolved;
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function abortError(): Error {
  const error = new Error('The MCP request was aborted.');
  error.name = 'AbortError';
  return error;
}

function invalidRequest(): EgressPolicyError {
  return new EgressPolicyError(
    'INVALID_MCP_REQUEST',
    'The MCP request is invalid.',
  );
}
