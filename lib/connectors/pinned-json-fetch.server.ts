import * as http from 'node:http';
import * as https from 'node:https';
import { isIP } from 'node:net';
import {
  createPinnedLookup,
  EgressPolicyError,
  resolveMcpEgressTarget,
  type EgressLookup,
  type ResolvedEgressTarget,
} from './egress-policy.ts';

// Node HTTP/TLS imports intentionally make this boundary unavailable to client bundles.

const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_MAX_REQUEST_BYTES = 64 * 1024;
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 8_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface PinnedJsonResponse {
  body: unknown;
  finalUrl: string;
  status: number;
}

interface RawResponse {
  body: unknown;
  location: string | null;
  status: number;
}

interface PinnedRequest {
  authorization?: string;
  body?: string;
  contentType?: 'application/json' | 'application/x-www-form-urlencoded';
  method: 'GET' | 'POST';
}

export interface PinnedJsonFetchOptions {
  allowLocalhost?: boolean;
  lookup?: EgressLookup;
  maxBytes?: number;
  maxRedirects?: number;
  requestTarget?: (
    target: ResolvedEgressTarget,
    limits: { maxBytes: number; timeoutMs: number },
    request?: PinnedRequest,
  ) => Promise<RawResponse>;
  timeoutMs?: number;
}

export async function fetchPinnedJson(
  rawUrl: string,
  options: PinnedJsonFetchOptions = {},
): Promise<PinnedJsonResponse> {
  const maxBytes = boundedInteger(options.maxBytes, DEFAULT_MAX_BYTES, 1, 1024 * 1024);
  const maxRedirects = boundedInteger(options.maxRedirects, DEFAULT_MAX_REDIRECTS, 0, 5);
  const timeoutMs = boundedInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS, 250, 30_000);
  const requestTarget = options.requestTarget ?? requestPinnedTarget;
  let currentUrl = rawUrl;

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    const target = await resolveMcpEgressTarget(currentUrl, {
      allowLocalhost: options.allowLocalhost,
      lookup: options.lookup,
    });
    const response = await requestTarget(
      target,
      { maxBytes, timeoutMs },
      { method: 'GET' },
    );
    if (!REDIRECT_STATUSES.has(response.status)) {
      if (response.status !== 200) {
        throw new EgressPolicyError(
          'EGRESS_UPSTREAM_REJECTED',
          'The connector metadata endpoint returned an unsuccessful response.',
        );
      }
      return { body: response.body, finalUrl: target.url.toString(), status: response.status };
    }
    if (!response.location || redirects === maxRedirects) {
      throw new EgressPolicyError(
        'EGRESS_REDIRECT_REJECTED',
        'The connector metadata redirect could not be followed safely.',
      );
    }
    currentUrl = new URL(response.location, target.url).toString();
  }

  throw new EgressPolicyError(
    'EGRESS_REDIRECT_REJECTED',
    'The connector metadata redirect could not be followed safely.',
  );
}

export async function postPinnedJson(
  rawUrl: string,
  body: unknown,
  options: PinnedJsonFetchOptions = {},
): Promise<PinnedJsonResponse> {
  const maxBytes = boundedInteger(options.maxBytes, DEFAULT_MAX_BYTES, 1, 1024 * 1024);
  const timeoutMs = boundedInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS, 250, 30_000);
  let serializedBody: string;
  try {
    const serialized = JSON.stringify(body);
    if (typeof serialized !== 'string') throw new Error();
    serializedBody = serialized;
  } catch {
    throw new EgressPolicyError(
      'INVALID_EGRESS_REQUEST',
      'The connector request is invalid.',
    );
  }
  if (Buffer.byteLength(serializedBody, 'utf8') > DEFAULT_MAX_REQUEST_BYTES) {
    throw new EgressPolicyError(
      'EGRESS_REQUEST_TOO_LARGE',
      'The connector request exceeds the size limit.',
    );
  }

  const target = await resolveMcpEgressTarget(rawUrl, {
    allowLocalhost: options.allowLocalhost,
    lookup: options.lookup,
  });
  const response = await (options.requestTarget ?? requestPinnedTarget)(
    target,
    { maxBytes, timeoutMs },
    { body: serializedBody, contentType: 'application/json', method: 'POST' },
  );
  if (REDIRECT_STATUSES.has(response.status)) {
    throw new EgressPolicyError(
      'EGRESS_REDIRECT_REJECTED',
      'The connector registration endpoint must not redirect.',
    );
  }
  if (response.status !== 200 && response.status !== 201) {
    throw new EgressPolicyError(
      'EGRESS_UPSTREAM_REJECTED',
      'The connector registration endpoint returned an unsuccessful response.',
    );
  }
  return { body: response.body, finalUrl: target.url.toString(), status: response.status };
}

export async function postPinnedForm(
  rawUrl: string,
  body: URLSearchParams,
  options: PinnedJsonFetchOptions & { authorization?: string } = {},
): Promise<PinnedJsonResponse> {
  const maxBytes = boundedInteger(options.maxBytes, DEFAULT_MAX_BYTES, 1, 1024 * 1024);
  const timeoutMs = boundedInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS, 250, 30_000);
  const serializedBody = body.toString();
  const authorization = options.authorization;
  if (
    Buffer.byteLength(serializedBody, 'utf8') > DEFAULT_MAX_REQUEST_BYTES
    || (authorization !== undefined
      && (authorization.length > 16_384 || !authorization.startsWith('Basic ')))
  ) {
    throw new EgressPolicyError(
      'INVALID_EGRESS_REQUEST',
      'The connector request is invalid.',
    );
  }

  const target = await resolveMcpEgressTarget(rawUrl, {
    allowLocalhost: options.allowLocalhost,
    lookup: options.lookup,
  });
  const response = await (options.requestTarget ?? requestPinnedTarget)(
    target,
    { maxBytes, timeoutMs },
    {
      authorization,
      body: serializedBody,
      contentType: 'application/x-www-form-urlencoded',
      method: 'POST',
    },
  );
  if (REDIRECT_STATUSES.has(response.status)) {
    throw new EgressPolicyError(
      'EGRESS_REDIRECT_REJECTED',
      'The connector token endpoint must not redirect.',
    );
  }
  return { body: response.body, finalUrl: target.url.toString(), status: response.status };
}

async function requestPinnedTarget(
  target: ResolvedEgressTarget,
  limits: { maxBytes: number; timeoutMs: number },
  pinnedRequest: PinnedRequest = { method: 'GET' },
): Promise<RawResponse> {
  const client = target.url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const lookup = createPinnedLookup(target.address, target.family);
    const request = client.request(target.url, {
      headers: {
        accept: 'application/json',
        ...(pinnedRequest.body === undefined ? {} : {
          'content-length': Buffer.byteLength(pinnedRequest.body, 'utf8'),
          'content-type': pinnedRequest.contentType ?? 'application/json',
        }),
        ...(pinnedRequest.authorization === undefined ? {} : {
          authorization: pinnedRequest.authorization,
        }),
        'user-agent': 'Paradox-Connector-OAuth/1.0',
      },
      lookup,
      method: pinnedRequest.method,
      servername: isIP(stripIpv6Brackets(target.url.hostname)) === 0
        ? target.url.hostname
        : undefined,
    }, (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location ?? null;
      if (REDIRECT_STATUSES.has(status)) {
        response.resume();
        clearTimeout(deadline);
        resolve({ body: null, location, status });
        return;
      }

      const contentType = String(response.headers['content-type'] ?? '')
        .split(';', 1)[0]
        .trim()
        .toLowerCase();
      const declaredLength = Number(response.headers['content-length'] ?? 0);
      if (
        (contentType !== 'application/json' && !contentType.endsWith('+json'))
        || (Number.isFinite(declaredLength) && declaredLength > limits.maxBytes)
      ) {
        clearTimeout(deadline);
        response.destroy();
        reject(new EgressPolicyError(
          'EGRESS_RESPONSE_REJECTED',
          'The connector metadata response is not acceptable.',
        ));
        return;
      }

      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limits.maxBytes) {
          response.destroy(new EgressPolicyError(
            'EGRESS_RESPONSE_TOO_LARGE',
            'The connector metadata response exceeds the size limit.',
          ));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          clearTimeout(deadline);
          resolve({
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown,
            location,
            status,
          });
        } catch {
          reject(new EgressPolicyError(
            'EGRESS_RESPONSE_REJECTED',
            'The connector metadata response is not valid JSON.',
          ));
        }
      });
      response.on('error', (error) => {
        clearTimeout(deadline);
        reject(error);
      });
    });
    const deadline = setTimeout(() => {
      request.destroy(new EgressPolicyError(
        'EGRESS_TIMEOUT',
        'The connector metadata request timed out.',
      ));
    }, limits.timeoutMs);
    request.setTimeout(limits.timeoutMs, () => {
      request.destroy(new EgressPolicyError(
        'EGRESS_TIMEOUT',
        'The connector metadata request timed out.',
      ));
    });
    request.on('error', (error) => {
      clearTimeout(deadline);
      reject(error instanceof EgressPolicyError
        ? error
        : new EgressPolicyError(
          'EGRESS_UNAVAILABLE',
          'The connector metadata endpoint is unavailable.',
        ));
    });
    request.end(pinnedRequest.body);
  });
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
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
      'The connector egress limit is invalid.',
    );
  }
  return resolved;
}
