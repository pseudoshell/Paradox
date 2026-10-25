import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(process.cwd());

test('CONNECTORS-REOPEN-01 Slice 5: proxy.ts permits public unauthenticated access to /oauth/client-metadata and /auth/connectors/callback', () => {
  const proxyPath = resolve(rootDir, 'lib/supabase/proxy.ts');
  const source = readFileSync(proxyPath, 'utf-8');

  // Verify /oauth/client-metadata is in PUBLIC_AUTH_PATHS
  assert.ok(
    source.includes("'/oauth/client-metadata'"),
    'proxy.ts must include /oauth/client-metadata in PUBLIC_AUTH_PATHS',
  );

  // Verify /auth/connectors/callback is in PUBLIC_AUTH_PATHS
  assert.ok(
    source.includes("'/auth/connectors/callback'"),
    'proxy.ts must include /auth/connectors/callback in PUBLIC_AUTH_PATHS',
  );

  // Verify isBrowserPage excludes /oauth/client-metadata so it returns JSON directly rather than redirecting to login
  assert.ok(
    source.includes("pathname !== '/oauth/client-metadata'"),
    'isBrowserPage must exclude /oauth/client-metadata to prevent login redirects on client metadata fetches',
  );
});

test('CONNECTORS-REOPEN-01 Slice 5: tools sync route sanitizes error logging to emit safe metadata only', () => {
  const routePath = resolve(rootDir, 'app/api/connectors/[installationId]/tools/route.ts');
  const source = readFileSync(routePath, 'utf-8');

  // Ensure raw error is not logged wholesale to console.error
  assert.equal(
    source.includes("console.error('[CONNECTOR_TOOL_SYNC_ERROR]', error)"),
    false,
    'tools sync route must not log raw error object wholesale',
  );

  // Ensure safe structured metadata is logged with code and installationId
  assert.ok(
    source.includes("console.error('[CONNECTOR_TOOL_SYNC_ERROR]', {"),
    'tools sync route must log structured error metadata',
  );
  assert.ok(
    source.includes('code: errorCode'),
    'tools sync route must log categorized error code',
  );
  assert.ok(
    source.includes('installationId:'),
    'tools sync route must log installation identifier',
  );
});
