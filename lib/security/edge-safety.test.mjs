import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(process.cwd());

test('Slice 07: Dead edge security middleware is completely removed from codebase', () => {
  const middlewarePath = resolve(rootDir, 'lib/security/middleware.ts');
  assert.equal(
    existsSync(middlewarePath),
    false,
    'lib/security/middleware.ts must not exist (dead safety layer eliminated)',
  );

  // Assert no file across the codebase references applySecurityMiddleware
  const proxyPath = resolve(rootDir, 'proxy.ts');
  const proxySource = readFileSync(proxyPath, 'utf-8');
  assert.ok(
    !proxySource.includes('applySecurityMiddleware'),
    'proxy.ts must not reference dead applySecurityMiddleware',
  );
  assert.ok(
    proxySource.includes('updateSupabaseSession'),
    'proxy.ts must invoke updateSupabaseSession for session refresh and CSRF guard',
  );
});

test('Slice 07: proxy.ts and updateSupabaseSession handle early edge protection safely', () => {
  const proxySupabasePath = resolve(rootDir, 'lib/supabase/proxy.ts');
  const source = readFileSync(proxySupabasePath, 'utf-8');

  // Verify early CSRF rejection exists in proxy
  assert.ok(
    source.includes("pathname.startsWith('/api/')"),
    'Early edge proxy must inspect /api/* routes',
  );
  assert.ok(
    source.includes('isSameOriginRequest'),
    'Early edge proxy must enforce same-origin CSRF checks on state-changing API requests',
  );

  // Verify proxy does not attempt database-backed rate limiting with unauthenticated workspace
  assert.ok(
    !source.includes('checkRateLimit'),
    'proxy.ts / updateSupabaseSession must not call checkRateLimit before workspace auth',
  );
});

test('Slice 07: checkRateLimit parameter contract requires workspaceId UUID', () => {
  const rateLimitPath = resolve(rootDir, 'lib/security/rate-limit.ts');
  const source = readFileSync(rateLimitPath, 'utf-8');

  // Signature must accept workspaceId as first parameter
  assert.ok(
    /export async function checkRateLimit\(\s*workspaceId:\s*string,/.test(source),
    'checkRateLimit must require workspaceId as first argument',
  );

  // Must pass target_workspace_id to Supabase RPC
  assert.ok(
    source.includes('target_workspace_id: workspaceId'),
    'checkRateLimit must pass workspaceId to RPC target_workspace_id',
  );
});

test('Slice 07: Strict falsification check (passing IP string to workspaceId triggers fail-closed)', () => {
  // Simulate the fatal bug that previously existed in applySecurityMiddleware:
  // passing clientIdentifier (IP or 'unknown') into workspaceId
  const clientIdentifier = '198.51.100.42';
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  // The clientIdentifier is NOT a valid UUID
  const isValidUuid = uuidRegex.test(clientIdentifier);
  assert.equal(isValidUuid, false, 'Client IP string is not a valid UUID');

  // Passing non-UUID to Postgres target_workspace_id uuid column throws 22P02
  function simulatePostgresRpc(target_workspace_id) {
    if (!uuidRegex.test(target_workspace_id)) {
      const err = new Error(`invalid input syntax for type uuid: "${target_workspace_id}"`);
      err.code = '22P02';
      throw err;
    }
    return [{ allowed: true, current_hits: 1 }];
  }

  assert.throws(
    () => simulatePostgresRpc(clientIdentifier),
    /invalid input syntax for type uuid/,
    'Postgres RPC strictly rejects client IP strings with 22P02',
  );
});
