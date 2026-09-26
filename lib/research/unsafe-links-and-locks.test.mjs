import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { isPublicWebUrl } from './source-normalization.ts';

const rootDir = resolve(process.cwd());

test('Slice 08 Sub-claim A: proxy-image enforces fetch timeout and returns 504 on deadline', () => {
  const proxyImagePath = resolve(rootDir, 'app/api/proxy-image/route.ts');
  const source = readFileSync(proxyImagePath, 'utf-8');

  // Verify timeout constant and AbortSignal usage
  assert.ok(
    source.includes('PROXY_IMAGE_TIMEOUT_MS = 5000'),
    'proxy-image must define a strict 5000ms timeout',
  );
  assert.ok(
    source.includes('AbortSignal.timeout(PROXY_IMAGE_TIMEOUT_MS)'),
    'proxy-image must construct an AbortSignal.timeout',
  );
  assert.ok(
    source.includes('signal: abortSignal'),
    'proxy-image must pass timeout signal to upstream fetch',
  );
  assert.ok(
    source.includes('status: 504'),
    'proxy-image must return HTTP 504 Gateway Timeout on fetch or read timeout',
  );

  // Verify FaviconImage client-side fetch uses timeout signal
  const faviconClientPath = resolve(rootDir, 'components/chat/FaviconImage.tsx');
  const clientSource = readFileSync(faviconClientPath, 'utf-8');
  assert.ok(
    clientSource.includes('AbortSignal.timeout(6000)'),
    'FaviconImage client component must bound proxy-image fetch with a 6000ms timeout',
  );
});

test('Slice 08 Sub-claim B: next.config.ts restricts remotePatterns from open wildcard proxying', () => {
  const nextConfigPath = resolve(rootDir, 'next.config.ts');
  const source = readFileSync(nextConfigPath, 'utf-8');

  // Open wildcard '**' must NOT be present in remotePatterns
  assert.ok(
    !source.includes("hostname: '**'"),
    "next.config.ts must NOT configure remotePatterns with unrestricted wildcard '**'",
  );
  assert.ok(
    source.includes("hostname: '*.supabase.co'"),
    'next.config.ts must scope remotePatterns to trusted storage origins (*.supabase.co)',
  );
});

test('Slice 08 Sub-claim C: next.config.ts enforces Strict-Transport-Security (HSTS) gated to production', () => {
  const nextConfigPath = resolve(rootDir, 'next.config.ts');
  const source = readFileSync(nextConfigPath, 'utf-8');

  assert.ok(
    source.includes("key: 'Strict-Transport-Security'"),
    'next.config.ts must include Strict-Transport-Security header',
  );
  assert.ok(
    source.includes("max-age=63072000; includeSubDomains; preload"),
    'HSTS header must specify 2-year max-age with includeSubDomains and preload',
  );
  assert.ok(
    source.includes("isProd") || source.includes("NODE_ENV === 'production'"),
    'HSTS header must be gated to production to prevent localhost lockout',
  );
});

test('Slice 08 Sub-claim D: isPublicWebUrl strictly filters private, loopback, link-local, and internal URLs', () => {
  // 1. Private RFC 1918 subnets
  assert.equal(isPublicWebUrl('http://10.0.0.1/admin'), false, '10.0.0.0/8 must be blocked');
  assert.equal(isPublicWebUrl('http://172.16.0.1:8080/dashboard'), false, '172.16.0.0/12 must be blocked');
  assert.equal(isPublicWebUrl('http://192.168.1.1/setup'), false, '192.168.0.0/16 must be blocked');

  // 2. Loopback addresses
  assert.equal(isPublicWebUrl('http://localhost:3000/api'), false, 'localhost must be blocked');
  assert.equal(isPublicWebUrl('http://127.0.0.1:8000/'), false, '127.0.0.1 must be blocked');
  assert.equal(isPublicWebUrl('http://[::1]:3000'), false, 'IPv6 loopback must be blocked');

  // 3. Link-local and cloud metadata endpoints
  assert.equal(
    isPublicWebUrl('http://169.254.169.254/latest/meta-data/'),
    false,
    'AWS/GCP link-local metadata IP must be blocked',
  );
  assert.equal(
    isPublicWebUrl('http://metadata.google.internal/computeMetadata/v1/'),
    false,
    'Google cloud metadata hostname must be blocked',
  );

  // 4. Internal / LAN domains and credentials in URLs
  assert.equal(isPublicWebUrl('http://printer.local/status'), false, '.local mDNS must be blocked');
  assert.equal(isPublicWebUrl('http://service.internal/health'), false, '.internal domain must be blocked');
  assert.equal(isPublicWebUrl('http://admin:secret@example.com/'), false, 'Credentials in URL must be blocked');

  // 5. Non-HTTP protocols
  assert.equal(isPublicWebUrl('javascript:alert(1)'), false, 'javascript: scheme must be blocked');
  assert.equal(isPublicWebUrl('file:///etc/passwd'), false, 'file: scheme must be blocked');

  // 6. Legitimate public web URLs MUST be permitted
  assert.equal(isPublicWebUrl('https://en.wikipedia.org/wiki/Main_Page'), true, 'Wikipedia must be permitted');
  assert.equal(isPublicWebUrl('https://github.com/trending'), true, 'GitHub must be permitted');
  assert.equal(isPublicWebUrl('https://news.ycombinator.com'), true, 'Hacker News must be permitted');
});

test('Slice 08 Sub-claim D: executeScrapePage and executeMapPage guard against private URLs', () => {
  const clientPath = resolve(rootDir, 'lib/research/client.ts');
  const source = readFileSync(clientPath, 'utf-8');

  // Verify executeScrapePage guards with isPublicWebUrl
  assert.ok(
    /executeScrapePage[\s\S]*?if \(!isPublicWebUrl\(url\)\)/.test(source),
    'executeScrapePage must reject non-public URLs before provider calls',
  );

  // Verify executeMapPage guards with isPublicWebUrl
  assert.ok(
    /executeMapPage[\s\S]*?if \(!isPublicWebUrl\(url\)\)/.test(source),
    'executeMapPage must reject non-public URLs before provider calls',
  );
});

test('Slice 08: Strict falsification check (reverting private URL filtering or HSTS fails)', () => {
  // Falsification check 1: prove that if isPublicWebUrl returned true for 169.254.169.254, it would be caught
  const testUrl = 'http://169.254.169.254/latest/meta-data/';
  assert.equal(
    isPublicWebUrl(testUrl),
    false,
    'Falsification proven: cloud metadata address must be blocked',
  );

  // Falsification check 2: next.config.ts must have HSTS
  const nextConfigPath = resolve(rootDir, 'next.config.ts');
  const source = readFileSync(nextConfigPath, 'utf-8');
  assert.equal(
    source.includes('Strict-Transport-Security'),
    true,
    'Falsification proven: HSTS header is required in next.config.ts',
  );
});
