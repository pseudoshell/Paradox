import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const routePath = resolve(
  process.cwd(),
  'app/auth/connectors/callback/route.ts',
);

function renderCallbackScript(success) {
  const source = readFileSync(routePath, 'utf-8');
  const match = source.match(/<script nonce="\$\{nonce\}">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the callback page must keep its inline handshake script');
  const payload = JSON.stringify({
    type: success ? 'PARADOX_CONNECTOR_OAUTH_SUCCESS' : 'PARADOX_CONNECTOR_OAUTH_ERROR',
    installationId: '01900000-0000-7000-8000-000000000001',
  }).replaceAll('<', '\\u003c');
  const rendered = match[1]
    .replace('${payload}', payload)
    .replace('${result.success}', String(success))
    .replace(
      "${JSON.stringify(result.installationId ?? '')}",
      JSON.stringify('01900000-0000-7000-8000-000000000001'),
    );
  assert.equal(rendered.includes('${'), false, 'every interpolation must resolve');
  return rendered;
}

function runInPopup(script, { opener }) {
  const posted = [];
  const window = {
    closed: false,
    close() { window.closed = true; },
    location: {
      origin: 'http://localhost:3000',
      replaced: null,
      replace(url) { window.location.replaced = url; },
    },
    opener: opener ? { postMessage: (data, origin) => posted.push({ data, origin }) } : null,
  };
  const controls = new Map();
  const document = {
    getElementById(id) {
      if (!controls.has(id)) controls.set(id, { hidden: true, listeners: new Map() });
      const element = controls.get(id);
      return {
        get hidden() { return element.hidden; },
        set hidden(value) { element.hidden = value; },
        addEventListener(type, listener) { element.listeners.set(type, listener); },
      };
    },
  };
  const timers = [];
  runInNewContext(script, {
    window,
    document,
    setTimeout: (callback) => { timers.push(callback); },
    encodeURIComponent,
  });
  return { posted, window, controls, timers };
}

test('the callback page posts an object payload to the opener and closes itself', () => {
  const { posted, window } = runInPopup(renderCallbackScript(true), { opener: true });
  assert.equal(posted.length, 1);
  assert.equal(typeof posted[0].data, 'object', 'the opener handler reads structured data');
  assert.equal(posted[0].data.type, 'PARADOX_CONNECTOR_OAUTH_SUCCESS');
  assert.equal(posted[0].data.installationId, '01900000-0000-7000-8000-000000000001');
  assert.equal(posted[0].origin, 'http://localhost:3000');
  assert.equal(window.closed, true);
});

test('a popup that cannot close itself offers a close control instead of stranding the user', () => {
  const script = renderCallbackScript(true);
  const { controls, timers, window } = runInPopup(script, { opener: true });
  window.closed = false;
  for (const timer of timers) timer();
  assert.equal(controls.get('close-row').hidden, false);
  const click = controls.get('close-window').listeners.get('click');
  assert.equal(typeof click, 'function', 'the close control must be wired');
  click();
  assert.equal(window.closed, true);
  for (const timer of timers) timer();
  assert.equal(controls.get('close-hint').hidden, false);
});

test('a severed opener falls back to loading the app with the completed installation', () => {
  const { posted, window } = runInPopup(renderCallbackScript(true), { opener: false });
  assert.equal(posted.length, 0);
  assert.match(
    window.location.replaced,
    /^\/apps\?connector_oauth=success&installation=01900000-0000-7000-8000-000000000001$/,
  );
});
