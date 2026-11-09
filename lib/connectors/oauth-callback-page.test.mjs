import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const routePath = resolve(
  process.cwd(),
  'app/auth/connectors/callback/route.ts',
);
const installationId = '01900000-0000-7000-8000-000000000001';

function renderCallbackScript(success) {
  const source = readFileSync(routePath, 'utf-8');
  const match = source.match(/<script nonce="\$\{nonce\}">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the callback page must keep its inline handshake script');
  const payload = JSON.stringify({
    type: success
      ? 'PARADOX_CONNECTOR_OAUTH_SUCCESS'
      : 'PARADOX_CONNECTOR_OAUTH_ERROR',
    installationId,
  }).replaceAll('<', '\\u003c');
  const rendered = match[1]
    .replace('${payload}', payload)
    .replace('${result.success}', String(success))
    .replace(
      "${JSON.stringify(result.installationId ?? '')}",
      JSON.stringify(installationId),
    )
    .replace('${JSON.stringify(CONNECTOR_OAUTH_CHANNEL_NAME)}', '"paradox-connector-oauth"');
  assert.equal(rendered.includes('${'), false, 'every interpolation must resolve');
  return rendered;
}

function runInPopup(script, { closable = true, opener = true } = {}) {
  const posted = [];
  const broadcasts = [];
  const window = {
    closed: false,
    close() { if (closable) window.closed = true; },
    location: {
      origin: 'http://localhost:3000',
      replaced: null,
      replace(url) { window.location.replaced = url; },
    },
    opener: opener ? { postMessage: (data, origin) => posted.push({ data, origin }) } : null,
  };
  const controls = new Map();
  const document = {
    hidden: false,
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
  class BroadcastChannel {
    constructor(name) { this.name = name; }
    postMessage(data) { broadcasts.push({ data, name: this.name }); }
    close() {}
    set onmessage(_) {}
  }
  runInNewContext(script, {
    BroadcastChannel,
    document,
    encodeURIComponent,
    setTimeout: (callback) => { timers.push(callback); },
    window,
  });
  return { broadcasts, controls, posted, timers, window };
}

test('the callback page posts an object payload to the opener, broadcasts it, and closes itself', () => {
  const { broadcasts, posted, window } = runInPopup(renderCallbackScript(true));
  assert.equal(posted.length, 1);
  assert.equal(typeof posted[0].data, 'object', 'the opener handler reads structured data');
  assert.equal(posted[0].data.type, 'PARADOX_CONNECTOR_OAUTH_SUCCESS');
  assert.equal(posted[0].data.installationId, installationId);
  assert.equal(posted[0].origin, 'http://localhost:3000');
  assert.deepEqual(broadcasts.map(entry => entry.name), ['paradox-connector-oauth']);
  assert.equal(broadcasts[0].data.installationId, installationId);
  assert.equal(window.closed, true);
});

test('a popup that cannot close itself offers a close control and returns the window to the app', () => {
  const { controls, timers, window } = runInPopup(renderCallbackScript(true), {
    closable: false,
  });
  assert.equal(controls.get('close-row')?.hidden, false);
  assert.equal(controls.get('countdown-note')?.hidden, false);
  const click = controls.get('close-window').listeners.get('click');
  assert.equal(typeof click, 'function', 'the close control must be wired');
  click();
  for (const timer of timers) timer();
  assert.equal(controls.get('close-hint').hidden, false);
  assert.equal(
    window.location.replaced,
    `/apps?connector_oauth=success&installation=${installationId}`,
  );
});

test('a sealed opener still reaches the app through the broadcast channel', () => {
  const { broadcasts, posted, timers, window } = runInPopup(renderCallbackScript(true), {
    closable: false,
    opener: false,
  });
  assert.equal(posted.length, 0);
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].data.installationId, installationId);
  for (const timer of timers) timer();
  assert.match(window.location.replaced, /^\/apps\?connector_oauth=success&installation=/);
});

test('a failed authorization never sends the popup to the app', () => {
  const { broadcasts, controls, timers, window } = runInPopup(
    renderCallbackScript(false),
    { closable: false },
  );
  assert.equal(broadcasts[0].data.type, 'PARADOX_CONNECTOR_OAUTH_ERROR');
  assert.equal(controls.get('close-row')?.hidden, false);
  for (const timer of timers) timer();
  assert.equal(window.location.replaced, null);
});
