import test from 'node:test';
import assert from 'node:assert/strict';
import { SANDBOX_HOME, firstLine, resolveSandboxPath, truncateOutput } from './paths.ts';

test('Sandbox paths: relative paths resolve inside the home', () => {
  assert.deepEqual(resolveSandboxPath('notes.md'), { ok: true, path: '/data/home/notes.md' });
  assert.deepEqual(resolveSandboxPath('/data/home/app/main.py'), { ok: true, path: '/data/home/app/main.py' });
  assert.deepEqual(resolveSandboxPath('./a/./b.txt'), { ok: true, path: '/data/home/a/b.txt' });
});

test('Sandbox paths: traversal out of the home is refused', () => {
  for (const attempted of ['../etc/passwd', '/data/home/../../etc/passwd', '/etc/passwd', '/data', '/', 'a/../../b']) {
    const result = resolveSandboxPath(attempted);
    assert.equal(result.ok, false, `${attempted} must be refused`);
  }
});

test('Sandbox paths: empty and malformed input is refused', () => {
  assert.equal(resolveSandboxPath('').ok, false);
  assert.equal(resolveSandboxPath('   ').ok, false);
  assert.equal(resolveSandboxPath(undefined).ok, false);
  assert.equal(resolveSandboxPath('a\0b').ok, false);
});

test('Sandbox paths: the home itself stays addressable', () => {
  assert.deepEqual(resolveSandboxPath(SANDBOX_HOME), { ok: true, path: SANDBOX_HOME });
});

test('Sandbox output: long output is cut and marked', () => {
  const short = truncateOutput('hello', 10);
  assert.equal(short.truncated, false);
  const long = truncateOutput('a'.repeat(50), 10);
  assert.equal(long.truncated, true);
  assert.ok(long.text.startsWith('aaaaaaaaaa'));
  assert.match(long.text, /truncated at 10 characters/);
});

test('Sandbox output: the first line is what a label can carry', () => {
  assert.equal(firstLine('npm test\nsecond'), 'npm test');
  assert.equal(firstLine('\n\n  ls -la  \n'), 'ls -la');
  assert.equal(firstLine('', ), '');
  assert.equal(firstLine('x'.repeat(200), 10), 'xxxxxxxxxx…');
});
