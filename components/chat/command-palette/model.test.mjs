import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEntries,
  filterChats,
  matchCommandActions,
  mergeChats,
  toCommandPaletteChat,
} from './model.ts';

const NOW = new Date('2026-11-06T12:00:00Z').getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function chat(id, title, ago) {
  return {
    createdAt: NOW - ago,
    id,
    modelMode: 'chat',
    parentChatId: null,
    title,
    updatedAt: NOW - ago,
  };
}

test('an empty query offers every action, in registry order', () => {
  const actions = matchCommandActions('');

  assert.equal(actions.length, 4);
  assert.deepEqual(
    actions.map((action) => action.id),
    ['new-chat', 'library', 'apps-tools', 'settings'],
  );
  assert.ok(actions.every((action) => action.type === 'action'));
});

test('actions match on their title and their keywords', () => {
  assert.deepEqual(matchCommandActions('settings').map((action) => action.id), ['settings']);
  assert.deepEqual(matchCommandActions('mcp').map((action) => action.id), ['apps-tools']);
  assert.deepEqual(matchCommandActions('nothing-here'), []);
});

test('an empty query shows the five most recent chats', () => {
  const chats = Array.from({ length: 9 }, (_, index) => chat(`c${index}`, `Chat ${index}`, index * HOUR));

  assert.equal(filterChats(chats, '').length, 5);
});

test('a query filters by title and sorts newest first', () => {
  const chats = [
    chat('old', 'Taxes 2024', 9 * DAY),
    chat('new', 'Taxes 2026', 2 * HOUR),
    chat('other', 'Deployment notes', 3 * HOUR),
  ];

  const matched = filterChats(chats, 'taxes');

  assert.deepEqual(matched.map((item) => item.id), ['new', 'old']);
});

test('merging keeps the local order and never repeats a chat', () => {
  const local = [chat('a', 'A', HOUR), chat('b', 'B', 2 * HOUR)];
  const server = [chat('b', 'B', 2 * HOUR), chat('c', 'C', 3 * HOUR)];

  assert.deepEqual(mergeChats(local, server).map((item) => item.id), ['a', 'b', 'c']);
});

test('entries put actions first and group chats by day', () => {
  const chats = [
    chat('today', 'Today chat', HOUR),
    chat('yesterday', 'Yesterday chat', DAY + 2 * HOUR),
    chat('older', 'Older chat', 4 * DAY),
  ];

  const entries = buildEntries(matchCommandActions(''), chats, NOW);
  const categories = entries.map((entry) => entry.category);

  assert.deepEqual(categories.slice(0, 4), ['Actions', 'Actions', 'Actions', 'Actions']);
  assert.deepEqual(categories.slice(4), ['Today', 'Yesterday', 'Last 7 Days']);
  assert.deepEqual(
    entries.map((entry) => entry.key),
    [
      'action-new-chat',
      'action-library',
      'action-apps-tools',
      'action-settings',
      'chat-today',
      'chat-yesterday',
      'chat-older',
    ],
  );
});

test('an older chat carries its resolved timestamps into the row item', () => {
  const entries = buildEntries([], [chat('older', 'Older chat', 4 * DAY)], NOW);
  const item = entries[0].item;

  assert.equal(item.type, 'chat');
  assert.equal(item.updatedAt, NOW - 4 * DAY);
  assert.equal(item.createdAt, NOW - 4 * DAY);
});

test('a cloud record becomes the chat shape the palette stores', () => {
  const mapped = toCommandPaletteChat({
    createdAt: '2026-11-06T10:00:00Z',
    id: 'chat-1',
    modelId: 'gpt-6-astra',
    title: 'Hello',
    updatedAt: '2026-11-06T11:00:00Z',
  });

  assert.equal(mapped.id, 'chat-1');
  assert.equal(mapped.modelMode, 'gpt-6-astra');
  assert.equal(mapped.updatedAt, new Date('2026-11-06T11:00:00Z').getTime());
  assert.equal(mapped.parentChatId, null);
});
