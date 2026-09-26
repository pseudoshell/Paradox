import { NextRequest, NextResponse } from 'next/server';
import { enforceRequestSecurity } from '@/lib/security/request-guard.server';
import { ProxyGuardError, validateProxyResponseHeaders } from '@/lib/security/proxy-guard';

const MAX_PROXY_IMAGE_BYTES = 5 * 1024 * 1024;
const PROXY_IMAGE_TIMEOUT_MS = 5000;

export async function GET(req: NextRequest) {
  try {
    const security = await enforceRequestSecurity(req, {
      bucketPrefix: 'api.proxy-image',
      maxHits: 120,
      windowType: '1m',
      requireSameOrigin: false,
    });
    if (security instanceof Response) return security;
    const { searchParams } = new URL(req.url);
    const targetUrl = searchParams.get('url');

    if (!targetUrl) {
      return new Response(JSON.stringify({ error: 'Missing target url parameter' }), { status: 400 });
    }

    // Validate URL safety
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid url format' }), { status: 400 });
    }

    if (parsedUrl.protocol !== 'https:') {
      return new Response(JSON.stringify({ error: 'Only HTTPS URLs are allowed' }), { status: 400 });
    }

    if (parsedUrl.hostname !== 'www.google.com') {
      return new Response(JSON.stringify({ error: 'Access to target URL host is restricted' }), { status: 400 });
    }

    if (!parsedUrl.pathname.startsWith('/s2/favicons')) {
      return new Response(JSON.stringify({ error: 'Access to target URL path is restricted' }), { status: 400 });
    }

    const abortSignal = AbortSignal.timeout(PROXY_IMAGE_TIMEOUT_MS);

    let response = await fetch(targetUrl, {
      redirect: 'manual',
      signal: abortSignal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    // Handle Google's favicon redirects to *.gstatic.com CDN safely
    if (response.status === 301 || response.status === 302 || response.status === 307 || response.status === 308) {
      const redirectUrlStr = response.headers.get('location');
      if (!redirectUrlStr) {
        return new Response(JSON.stringify({ error: 'Redirect location missing' }), { status: 400 });
      }

      let redirectUrl: URL;
      try {
        redirectUrl = new URL(redirectUrlStr, targetUrl);
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid redirect URL format' }), { status: 400 });
      }

      if (redirectUrl.protocol !== 'https:') {
        return new Response(JSON.stringify({ error: 'Only HTTPS redirect URLs are allowed' }), { status: 400 });
      }

      const allowedHosts = ['www.google.com', 'gstatic.com'];
      const isAllowedHost = allowedHosts.includes(redirectUrl.hostname) || redirectUrl.hostname.endsWith('.gstatic.com');

      if (!isAllowedHost) {
        return new Response(JSON.stringify({ error: 'Access to redirect target host is restricted' }), { status: 400 });
      }

      response = await fetch(redirectUrl.toString(), {
        redirect: 'error',
        signal: abortSignal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
    }

    if (!response.ok) {
      return new Response(JSON.stringify({ error: 'Failed to fetch external image' }), { status: response.status });
    }

    const contentType = response.headers.get('content-type');
    try {
      validateProxyResponseHeaders(contentType, response.headers.get('content-length'), {
        maxResponseSizeBytes: MAX_PROXY_IMAGE_BYTES,
      });
    } catch (error) {
      if (error instanceof ProxyGuardError) {
        return Response.json(
          { error: error.message },
          { status: error.code === 'RESPONSE_TOO_LARGE' ? 413 : 400 },
        );
      }
      throw error;
    }

    const buffer = await readBoundedResponse(response, MAX_PROXY_IMAGE_BYTES, abortSignal);

    return new NextResponse(Buffer.from(buffer), {
      headers: {
        'Content-Type': contentType!.split(';', 1)[0].trim().toLowerCase(),
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=86400' // Cache favicons for 1 day
      }
    });
  } catch (error: unknown) {
    const isTimeout = error instanceof Error
      && (error.name === 'TimeoutError' || error.name === 'AbortError' || error.message.includes('timed out'));
    if (isTimeout) {
      return new Response(JSON.stringify({ error: 'Image request timed out' }), { status: 504 });
    }
    console.error('Error proxying image:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Internal server error' }), { status: 500 });
  }
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (!response.body) throw new Error('Proxy response body is unavailable.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        throw signal.reason ?? new Error('Proxy response read timed out.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ProxyGuardError('RESPONSE_TOO_LARGE', 'Proxy response exceeds the size limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
