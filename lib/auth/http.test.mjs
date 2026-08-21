import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hasSupabaseAuthCookie,
  isSameOriginRequest,
  resolveSafeReturnPath,
  resolveSafeReturnUrl,
} from './http.ts';

test('recognizes whole and chunked Supabase Auth cookies only', () => {
  assert.equal(
    hasSupabaseAuthCookie([
      { name: 'theme' },
      { name: 'sb-project-ref-auth-token.0' },
    ]),
    true,
  );
  assert.equal(
    hasSupabaseAuthCookie([
      { name: 'theme' },
      { name: 'sb-project-ref-not-auth' },
    ]),
    false,
  );
});

test('returns a safe relative destination for server actions', () => {
  assert.equal(resolveSafeReturnPath('/chat/abc?panel=sources'), '/chat/abc?panel=sources');
  assert.equal(resolveSafeReturnPath('https://attacker.example'), '/chat');
});

test('allows only same-origin relative return destinations', () => {
  const requestUrl = 'https://paradox.example/auth/product/callback';

  assert.equal(
    resolveSafeReturnUrl(requestUrl, '/chat/abc?panel=sources').toString(),
    'https://paradox.example/chat/abc?panel=sources',
  );

  for (const candidate of [
    'https://attacker.example',
    '//attacker.example/path',
    '/\\attacker.example',
    null,
  ]) {
    assert.equal(
      resolveSafeReturnUrl(requestUrl, candidate).toString(),
      'https://paradox.example/chat',
    );
  }
});

test('requires an exact same-origin header for state-changing requests', () => {
  const requestUrl = 'https://paradox.example/api/product-auth/logout';

  assert.equal(
    isSameOriginRequest(requestUrl, 'https://paradox.example'),
    true,
  );
  assert.equal(
    isSameOriginRequest(requestUrl, 'https://attacker.example'),
    false,
  );
  assert.equal(isSameOriginRequest(requestUrl, null), false);
});
