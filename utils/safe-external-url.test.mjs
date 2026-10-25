import assert from 'node:assert/strict';
import test from 'node:test';

import { safeExternalHref } from './safe-external-url.ts';

test('returns absolute http and https URLs unchanged', () => {
  assert.equal(safeExternalHref('https://cal.com'), 'https://cal.com');
  assert.equal(
    safeExternalHref('http://example.com/path?x=1#y'),
    'http://example.com/path?x=1#y',
  );
  assert.equal(safeExternalHref('HTTPS://EXAMPLE.COM'), 'HTTPS://EXAMPLE.COM');
});

test('trims surrounding whitespace', () => {
  assert.equal(safeExternalHref('  https://cal.com  '), 'https://cal.com');
});

test('neutralises script and data schemes', () => {
  assert.equal(safeExternalHref('javascript:alert(1)'), '#');
  assert.equal(safeExternalHref('JavaScript:alert(1)'), '#');
  assert.equal(safeExternalHref('vbscript:msgbox(1)'), '#');
  assert.equal(safeExternalHref('data:text/html,<script>alert(1)</script>'), '#');
});

test('neutralises scheme obfuscation that the URL parser would decode', () => {
  assert.equal(safeExternalHref('java\tscript:alert(1)'), '#');
  assert.equal(safeExternalHref('java\nscript:alert(1)'), '#');
});

test('rejects empty, relative, and malformed values', () => {
  assert.equal(safeExternalHref(''), '#');
  assert.equal(safeExternalHref('   '), '#');
  assert.equal(safeExternalHref(null), '#');
  assert.equal(safeExternalHref(undefined), '#');
  assert.equal(safeExternalHref('/relative/path'), '#');
  assert.equal(safeExternalHref('//protocol-relative.example'), '#');
  assert.equal(safeExternalHref('not a url'), '#');
});

test('honours a caller supplied placeholder', () => {
  assert.equal(safeExternalHref('javascript:alert(1)', ''), '');
  assert.equal(safeExternalHref('https://ok.example', ''), 'https://ok.example');
});
