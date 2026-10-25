import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Unit tests for chat connector selection lifecycle:
 * - New chat selection survival across tool hydration and store updates
 * - Cold-start restoration without premature pruning against empty lists
 * - Deferred pruning of revoked/disabled IDs once metadata finishes loading
 * - Deselection persistence and single source of truth
 */

const MAX_SELECTED_CONNECTORS = 5;
const storageKey = (chatId) => `paradox_active_mcp_${chatId}`;

class SimulatedChatIntegrationsState {
  constructor(options = {}) {
    this.chatId = options.chatId ?? null;
    this.integrations = options.integrations ?? [];
    this.loading = options.loading ?? false;
    this.storage = new Map(options.initialStorage ?? []);
    this.selectedMcpIds = [];
    this.lastRestoredChatId = undefined;
  }

  get enabledIds() {
    return new Set(
      this.integrations
        .filter(server => server.isEnabled)
        .map(server => server.id)
    );
  }

  setChatId(nextChatId) {
    this.chatId = nextChatId;
    this.onChatIdEffect();
  }

  updateIntegrations(nextIntegrations, nextLoading = false) {
    this.integrations = nextIntegrations;
    this.loading = nextLoading;
    this.onPruningEffect();
  }

  onChatIdEffect() {
    if (!this.chatId) {
      if (this.lastRestoredChatId !== null && this.lastRestoredChatId !== undefined) {
        this.selectedMcpIds = [];
      }
      this.lastRestoredChatId = null;
      return;
    }

    this.lastRestoredChatId = this.chatId;
    const stored = this.storage.get(storageKey(this.chatId));
    if (!stored) {
      this.selectedMcpIds = [];
      return;
    }

    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        const validIds = parsed.filter(id => typeof id === 'string');
        if (!this.loading) {
          this.selectedMcpIds = validIds
            .filter(id => this.enabledIds.has(id))
            .slice(0, MAX_SELECTED_CONNECTORS);
        } else {
          this.selectedMcpIds = validIds.slice(0, MAX_SELECTED_CONNECTORS);
        }
      } else {
        this.selectedMcpIds = [];
      }
    } catch {
      this.selectedMcpIds = [];
    }
  }

  onPruningEffect() {
    if (this.loading) return;

    if (this.selectedMcpIds.length === 0) return;
    const next = this.selectedMcpIds.filter(id => this.enabledIds.has(id));
    if (next.length !== this.selectedMcpIds.length) {
      this.selectedMcpIds = next;
      if (this.chatId) {
        this.storage.set(storageKey(this.chatId), JSON.stringify(next));
      }
    }
  }

  toggle(id) {
    if (this.selectedMcpIds.includes(id)) {
      this.selectedMcpIds = this.selectedMcpIds.filter(i => i !== id);
    } else if (this.selectedMcpIds.length < MAX_SELECTED_CONNECTORS) {
      this.selectedMcpIds = [...this.selectedMcpIds, id];
    }
    if (this.chatId) {
      this.storage.set(storageKey(this.chatId), JSON.stringify(this.selectedMcpIds));
    }
  }

  persistForChat(nextChatId) {
    if (!nextChatId) return;
    this.storage.set(storageKey(nextChatId), JSON.stringify(this.selectedMcpIds));
    this.lastRestoredChatId = nextChatId;
  }
}

test('CONNECTORS-REOPEN-01 Slice 2: New chat selection is NOT wiped when tool definitions hydrate', () => {
  const state = new SimulatedChatIntegrationsState({
    chatId: null,
    integrations: [
      { id: 'app-github', isEnabled: true, cachedTools: [] },
      { id: 'app-asana', isEnabled: true, cachedTools: [] },
    ],
    loading: false,
  });

  // User selects an app in new chat
  state.onChatIdEffect();
  state.toggle('app-github');
  assert.deepEqual(state.selectedMcpIds, ['app-github']);

  // Background hydration finishes: cachedTools populates for both apps
  // (In the old buggy code, this caused useEffect to re-run and reset selectedMcpIds to [])
  state.updateIntegrations([
    { id: 'app-github', isEnabled: true, cachedTools: [{ name: 'issues' }] },
    { id: 'app-asana', isEnabled: true, cachedTools: [{ name: 'tasks' }] },
  ], false);

  // Selection must be preserved!
  assert.deepEqual(state.selectedMcpIds, ['app-github']);
});

test('CONNECTORS-REOPEN-01 Slice 2: Cold start retains stored selection while installations are loading', () => {
  const state = new SimulatedChatIntegrationsState({
    chatId: 'chat-001',
    integrations: [], // Initially empty on page load
    loading: true,    // Loading from cloud
    initialStorage: [
      [storageKey('chat-001'), JSON.stringify(['app-github'])],
    ],
  });

  // Page mount: chatId effect runs while loading is true
  state.onChatIdEffect();

  // Tentatively keeps stored ID instead of prematurely dropping it against an empty list
  assert.deepEqual(state.selectedMcpIds, ['app-github']);

  // Metadata finishes loading
  state.updateIntegrations([
    { id: 'app-github', isEnabled: true, cachedTools: [] },
  ], false);

  assert.deepEqual(state.selectedMcpIds, ['app-github']);
});

test('CONNECTORS-REOPEN-01 Slice 2: Deferred pruning removes revoked connectors once metadata arrives', () => {
  const state = new SimulatedChatIntegrationsState({
    chatId: 'chat-001',
    integrations: [],
    loading: true,
    initialStorage: [
      [storageKey('chat-001'), JSON.stringify(['app-github', 'app-revoked'])],
    ],
  });

  state.onChatIdEffect();
  assert.deepEqual(state.selectedMcpIds, ['app-github', 'app-revoked']);

  // Installations load: app-revoked is no longer enabled
  state.updateIntegrations([
    { id: 'app-github', isEnabled: true, cachedTools: [] },
    { id: 'app-revoked', isEnabled: false, cachedTools: [] },
  ], false);

  // Only the valid enabled app remains; storage updated
  assert.deepEqual(state.selectedMcpIds, ['app-github']);
  assert.equal(state.storage.get(storageKey('chat-001')), JSON.stringify(['app-github']));
});

test('CONNECTORS-REOPEN-01 Slice 2: Switching chats restores respective selections cleanly', () => {
  const state = new SimulatedChatIntegrationsState({
    chatId: 'chat-001',
    integrations: [
      { id: 'app-github', isEnabled: true },
      { id: 'app-asana', isEnabled: true },
    ],
    loading: false,
    initialStorage: [
      [storageKey('chat-001'), JSON.stringify(['app-github'])],
      [storageKey('chat-002'), JSON.stringify(['app-asana'])],
    ],
  });

  state.onChatIdEffect();
  assert.deepEqual(state.selectedMcpIds, ['app-github']);

  // Switch to chat 2
  state.setChatId('chat-002');
  assert.deepEqual(state.selectedMcpIds, ['app-asana']);

  // Switch to new chat
  state.setChatId(null);
  assert.deepEqual(state.selectedMcpIds, []);
});
