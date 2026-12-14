import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the computer status route answers with metadata, never the key', () => {
  const source = read('../../app/api/computer/status/route.ts');

  assert.match(source, /resolveWorkspaceComputerKey\(/, 'the key is resolved on the server');

  const payloads = [...source.matchAll(/NextResponse\.json\(([\s\S]*?)\);/g)].map(match => match[1]);
  assert.ok(payloads.length > 0, 'the route answers with JSON');
  for (const payload of payloads) {
    assert.doesNotMatch(payload, /\bapiKey\b/, 'no response body carries the api key');
    assert.doesNotMatch(payload, /\bsecret\b/i, 'no response body carries a secret');
    assert.doesNotMatch(payload, /wrapped_key|wrapping_nonce|wrapping_tag/, 'no response body carries key material');
  }

  assert.match(source, /hint: credential\.hint/, 'the masked hint is what the tab displays');
  assert.match(source, /'Cache-Control': 'private, no-store'/, 'a personal read is never cached');
});

test('the browser-side credential shape has no field a key could travel in', () => {
  const source = read('../credentials/client.ts');
  const schema = source.slice(source.indexOf('const credentialMetadataSchema'));

  for (const forbidden of ['secret', 'apiKey', 'wrapped', 'ciphertext']) {
    assert.doesNotMatch(schema.slice(0, 900), new RegExp(forbidden, 'i'));
  }
});

test('the sandbox never logs key material', () => {
  const files = ['account.server.ts', 'credentials.server.ts', 'service.server.ts', 'errors.ts', 'scope.server.ts'];

  for (const file of files) {
    const source = read(`./${file}`);
    for (const match of source.matchAll(/console\.\w+\(([\s\S]*?)\);/g)) {
      assert.doesNotMatch(match[1], /\bapiKey\b|\bsecret\b/i, `${file} logs no key material`);
    }
  }
});

test('the hint keeps the last four characters and nothing else', () => {
  const source = read('../credentials/crypto.ts');
  assert.match(source, /return `••••\$\{normalized\.slice\(-4\)\}`/);
});
