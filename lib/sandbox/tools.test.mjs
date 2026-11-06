import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

test('Computer tools: every tool is registered with a schema', () => {
  const source = read('lib/sandbox/tools.ts');
  for (const name of ['run_code', 'write_file', 'read_file', 'list_files', 'share_file', 'screenshot']) {
    assert.ok(source.includes(`${name}: tool({`), `${name} must be defined as an ai tool`);
  }
  assert.ok(source.includes('inputSchema: z.object('), 'tools must declare an input schema');
});

test('Computer tools: every tool resolves the chat machine before touching the provider', () => {
  const source = read('lib/sandbox/tools.ts');
  const executions = source.match(/execute: async/g) ?? [];
  const scoped = source.match(/withMachine\(/g) ?? [];
  assert.ok(executions.length >= 6, 'each tool must have an execute');
  assert.ok(scoped.length >= 6, 'every tool must go through withMachine');
});

test('Computer tools: path tooling never trusts the model with a raw path', () => {
  const source = read('lib/sandbox/tools.ts');
  assert.equal((source.match(/resolveSandboxPath\(/g) ?? []).length >= 3, true);
  assert.ok(!source.includes('path: z.string())'), 'paths must be validated before use');
});

test('Computer tools: registration is gated by the feature flag and the model', () => {
  const source = read('app/api/chat/_lib/tools.ts');
  assert.ok(
    source.includes('createComputerTools(computerScope, { shareFile })'),
    'computer tools must be registered with the file publisher',
  );
  assert.ok(source.includes('canUseComputer'), 'registration must be gated');
  assert.ok(source.includes('modelSupportsCustomTools(modelConfig)'), 'the model must support tools');
});

test('Computer tools: the chat route resolves a scope and tells the prompt', () => {
  const route = read('app/api/chat/route.ts');
  assert.ok(route.includes('resolveComputerScope(effectiveChatId)'), 'the route must resolve the scope');
  assert.ok(route.includes('computerScope,'), 'the scope must reach the tool builder');
  assert.ok(route.includes('canUseComputer,'), 'the prompt must know the computer exists');

  const prompt = read('app/api/chat/_lib/system-prompt.ts');
  assert.ok(prompt.includes('COMPUTER_INSTRUCTION'), 'the prompt must describe the computer');
  assert.ok(prompt.includes('if (canUseComputer)'), 'the instruction must be conditional');
});

test('Computer tools: handing a file back is gated on a publisher', () => {
  const source = read('lib/sandbox/tools.ts');
  assert.ok(source.includes('shareFile?: (file: ShareFileRequest)'), 'the publisher is injected');
  assert.ok(
    (source.match(/if \(!shareFile\) return/g) ?? []).length >= 2,
    'both file tools refuse when the chat cannot store files',
  );
  const builder = read('app/api/chat/_lib/tools.ts');
  assert.ok(builder.includes('shareFile,'), 'the builder must accept the publisher');
  assert.ok(builder.includes('{ shareFile }'), 'the publisher must reach the computer tools');
});

test('Computer tools: a shared file is measured before it is read', () => {
  const source = read('lib/sandbox/tools.ts');
  assert.ok(source.includes("stat -c '%F|%s'"), 'the kind and size must come from the machine');
  assert.ok(source.includes('MAX_SHARE_BYTES'), 'the platform cap must be enforced');
  const shareTool = source.slice(source.indexOf('share_file: tool({'), source.indexOf('screenshot: tool({'));
  assert.ok(
    shareTool.indexOf('size > MAX_SHARE_BYTES') < shareTool.indexOf('machine.files.read'),
    'the cap must be checked before the bytes are pulled',
  );
});

test('Computer tools: screenshots only accept http pages and clean up after themselves', () => {
  const source = read('lib/sandbox/tools.ts');
  assert.ok(source.includes('isCapturableUrl(url)'), 'the url must be validated');
  assert.ok(source.includes("'--headless=new'"), 'page captures run headless in the machine browser');
  assert.ok(source.includes('rm -f --'), 'the temporary capture is removed');
  assert.ok(source.includes('machine.desktop.screenshot()'), 'the desktop capture reuses the provider');
});
