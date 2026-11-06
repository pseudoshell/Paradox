import assert from 'node:assert/strict';
import test from 'node:test';

import { createTurnAttachments } from './turn-attachments.ts';

const file = (fileId, extra = {}) => ({
  category: 'image',
  fileId,
  id: fileId,
  mimeType: 'image/png',
  name: 'screenshot.png',
  size: 1024,
  source: 'computer',
  ...extra,
});

test('Turn attachments: files keep the order they were produced in', () => {
  const turn = createTurnAttachments();
  turn.add(file('a'));
  turn.add(file('b'));

  assert.deepEqual(turn.list.map((entry) => entry.fileId), ['a', 'b']);
});

test('Turn attachments: the same file is only shown once', () => {
  const turn = createTurnAttachments();
  const shown = [];
  turn.setEmitter((descriptor) => shown.push(descriptor.fileId));

  turn.add(file('a'));
  turn.add(file('a'));

  assert.deepEqual(turn.list.map((entry) => entry.fileId), ['a']);
  assert.deepEqual(shown, ['a']);
});

test('Turn attachments: the stream sees a file the moment it exists', () => {
  const turn = createTurnAttachments();
  const shown = [];
  turn.setEmitter((descriptor) => shown.push(descriptor.fileId));

  turn.add(file('a'));
  turn.setEmitter(null);
  turn.add(file('b'));

  assert.deepEqual(shown, ['a']);
  assert.deepEqual(turn.list.map((entry) => entry.fileId), ['a', 'b']);
});

test('Turn attachments: a turn without files stays empty', () => {
  const turn = createTurnAttachments();
  assert.equal(turn.list.length, 0);
  turn.setEmitter(null);
  assert.equal(turn.list.length, 0);
});
