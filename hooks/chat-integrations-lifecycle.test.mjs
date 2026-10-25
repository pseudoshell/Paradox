import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../app/(main)/chat/[[...chatId]]/_hooks/use-chat-integrations.ts', import.meta.url), 'utf8');

function renderHook(initialCloud, saved = []) {
  let cloud = initialCloud;
  let chatId = null;
  let cursor = 0;
  let dirty = false;
  let result;
  let effects = [];
  const slots = [];
  const storage = new Map(saved);
  const unchanged = (left, right) => left && right && left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]));
  const memo = (factory, deps) => {
    const index = cursor++;
    if (!slots[index] || !unchanged(slots[index].deps, deps)) {
      slots[index] = { value: factory(), deps };
    }
    return slots[index].value;
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => {
        const next = typeof value === 'function' ? value(slots[index]) : value;
        if (!Object.is(next, slots[index])) { slots[index] = next; dirty = true; }
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect(effect, deps) {
      const index = cursor++;
      if (!slots[index] || !unchanged(slots[index], deps)) {
        slots[index] = deps;
        effects.push(effect);
      }
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: module.exports, module, console,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    require: name => name === 'react' ? react : { useCloudConnectors: () => cloud },
  });
  function render() {
    for (let attempts = 0; attempts < 20; attempts++) {
      dirty = false;
      cursor = 0;
      effects = [];
      result = module.exports.useChatIntegrations(chatId);
      effects.forEach(effect => effect());
      if (!dirty) return result;
    }
    throw new Error('Hook did not settle');
  }
  return {
    render,
    changeChat: id => { chatId = id; return render(); },
    changeCloud: next => { cloud = next; return render(); },
    toggle: id => { result.handleToggleMcpId(id); return render(); },
    storage,
  };
}

const connected = () => [{ id: 'a', isEnabled: true, cachedTools: [] }];
const ids = result => Array.from(result.selectedMcpIds);

test('actual selection hook keeps new-chat selection through repeated hydration updates', () => {
  const h = renderHook({ integrations: connected(), loading: false, error: null });
  h.render();
  assert.deepEqual(ids(h.toggle('a')), ['a']);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(ids(h.changeCloud({ integrations: connected(), loading: false, error: null })), ['a']);
  }
});

test('actual hook preserves stored IDs on metadata failure and prunes only after a successful read', () => {
  const h = renderHook({ integrations: [], loading: true, error: null }, [['paradox_active_mcp_chat', '["a"]']]);
  assert.deepEqual(ids(h.changeChat('chat')), ['a']);
  assert.deepEqual(ids(h.changeCloud({ integrations: [], loading: false, error: 'offline' })), ['a']);
  assert.equal(h.storage.get('paradox_active_mcp_chat'), '["a"]');
  assert.deepEqual(ids(h.changeCloud({ integrations: connected(), loading: false, error: null })), ['a']);
  assert.deepEqual(ids(h.changeCloud({ integrations: [], loading: false, error: null })), []);
  assert.equal(h.storage.get('paradox_active_mcp_chat'), '[]');
});

test('actual hook does not restore an explicitly deselected connector on hydration', () => {
  const h = renderHook({ integrations: connected(), loading: false, error: null }, [['paradox_active_mcp_chat', '["a"]']]);
  h.changeChat('chat');
  assert.deepEqual(ids(h.toggle('a')), []);
  assert.deepEqual(ids(h.changeCloud({ integrations: connected(), loading: false, error: null })), []);
});

test('actual hook preserves selection on new-chat persistence then restores another chat', () => {
  const h = renderHook({ integrations: connected(), loading: false, error: null });
  h.render();
  const result = h.toggle('a');
  result.persistForChat('created');
  assert.deepEqual(ids(h.changeChat('created')), ['a']);
  assert.deepEqual(ids(h.changeChat('other')), []);
  assert.deepEqual(ids(h.changeChat('created')), ['a']);
});
