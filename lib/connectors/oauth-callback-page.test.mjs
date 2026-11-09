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
  const controls = new Map(
    ['countdown-note', 'countdown-seconds', 'close-hint', 'close-row', 'close-window']
      .map(id => [id, { hidden: id !== 'close-hint', listeners: new Map() }]),
  );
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
  const intervals = [];
  class BroadcastChannel {
    constructor(name) { this.name = name; }
    postMessage(data) { broadcasts.push({ data, name: this.name }); }
    close() {}
    set onmessage(_) {}
  }
  runInNewContext(script, {
    BroadcastChannel,
    clearInterval: () => undefined,
    document,
    encodeURIComponent,
    setInterval: (callback) => { intervals.push(callback); return intervals.length; },
    setTimeout: (callback) => { timers.push(callback); },
    String,
    window,
  });
  return { broadcasts, controls, intervals, posted, timers, window };
}

test('the callback page adopts the proxy nonce so its inline script is allowed to run', () => {
  const source = readFileSync(routePath, 'utf-8');
  assert.ok(
    source.includes("request.headers.get('x-nonce')"),
    'the page must reuse the nonce the proxy stamps on the response',
  );
  assert.equal(
    (source.match(/nonce: resolvePageNonce\(request\)/g) ?? []).length,
    2,
  );
  assert.ok(source.includes("script-src 'nonce-${nonce}'"));
});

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

test('a popup that cannot close itself counts down, offers a close control, and returns to the app', () => {
  const { controls, intervals, timers, window } = runInPopup(renderCallbackScript(true), {
    closable: false,
  });
  assert.equal(controls.get('close-row')?.hidden, false);
  assert.equal(controls.get('countdown-note')?.hidden, false, 'the countdown must be visible');
  assert.equal(controls.get('close-hint').hidden, false, 'the tab-close hint must be visible');
  const click = controls.get('close-window').listeners.get('click');
  assert.equal(typeof click, 'function', 'the close control must be wired');
  click();
  assert.equal(intervals.length, 1);
  for (let tick = 0; tick < 4; tick += 1) intervals[0]();
  assert.equal(
    window.location.replaced,
    `/apps?connector_oauth=success&installation=${installationId}`,
  );
});

test('a sealed opener still reaches the app through the broadcast channel', () => {
  const { broadcasts, intervals, posted, timers, window } = runInPopup(renderCallbackScript(true), {
    closable: false,
    opener: false,
  });
  assert.equal(timers.length, 0);
  assert.equal(posted.length, 0);
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].data.installationId, installationId);
  for (let tick = 0; tick < 4; tick += 1) intervals[0]();
  assert.match(window.location.replaced ?? '', /^\/apps\?connector_oauth=success&installation=/);
});

test('a failed authorization never sends the popup to the app', () => {
  const { broadcasts, controls, intervals, timers, window } = runInPopup(
    renderCallbackScript(false),
    { closable: false },
  );
  assert.equal(broadcasts[0].data.type, 'PARADOX_CONNECTOR_OAUTH_ERROR');
  assert.equal(controls.get('close-row')?.hidden, false);
  assert.equal(controls.get('countdown-note')?.hidden, true);
  for (const timer of timers) timer();
  assert.equal(intervals.length, 0, 'a failed authorization must not schedule a return');
  assert.equal(window.location.replaced, null);
});
