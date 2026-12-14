import assert from 'node:assert/strict';
import test from 'node:test';
import { collectReferencedArtifactIds, groupArtifactsByMessage } from './artifacts.ts';

function message(id, content, position = 0) {
  return {
    attachments: [],
    completedAt: '2026-12-01T00:01:00.000Z',
    content,
    createdAt: '2026-12-01T00:00:00.000Z',
    id,
    modelId: 'mercury-3',
    position,
    role: 'assistant',
    sources: [],
    taskActions: 0,
  };
}

function record(id, overrides = {}) {
  return {
    id,
    kind: 'markdown-document',
    markdown: `# ${id}\n\nBody of ${id}.`,
    sourceMessageId: null,
    sources: [],
    title: `Document ${id}`,
    ...overrides,
  };
}

const FIRST = '01a2619a-9e47-7114-a2b6-ead4018eded7';
const SECOND = '01a2619a-79a2-7c38-b3b1-b78890de2bba';

test('collectReferencedArtifactIds keeps first-mention order without duplicates', () => {
  const ids = collectReferencedArtifactIds([
    message('m1', `Report below.\n\n<artifact-ref id="${SECOND}" />`),
    message('m2', `Two:\n\n<artifact-ref id="${FIRST}" /><artifact-ref id="${SECOND}" />`),
  ]);

  assert.deepEqual(ids, [SECOND, FIRST]);
});

test('collectReferencedArtifactIds drops references that cannot name a stored row', () => {
  const ids = collectReferencedArtifactIds([
    message('m1', '<artifact-ref id="inline-report" /><artifact-ref id="not-a-uuid" />'),
  ]);

  assert.deepEqual(ids, []);
});

test('an artifact lands on the turn that names it', () => {
  const grouped = groupArtifactsByMessage({
    messages: [
      message('m1', 'Hello.'),
      message('m2', 'Here it is.\n\n<artifact-ref id="a1" />', 1),
    ],
    records: [record('a1')],
  });

  assert.deepEqual(Object.keys(grouped), ['m2']);
  assert.equal(grouped.m2.length, 1);
  assert.equal(grouped.m2[0].title, 'Document a1');
});

test('an artifact without an inline reference lands on the message that wrote it', () => {
  const grouped = groupArtifactsByMessage({
    messages: [message('m1', 'Plain answer.'), message('m2', 'Another.', 1)],
    records: [record('a1', { sourceMessageId: 'm2' })],
  });

  assert.deepEqual(Object.keys(grouped), ['m2']);
});

test('an artifact is shown once even when several turns mention it', () => {
  const grouped = groupArtifactsByMessage({
    messages: [
      message('m1', '<artifact-ref id="a1" />'),
      message('m2', 'Again: <artifact-ref id="a1" />', 1),
    ],
    records: [record('a1')],
  });

  assert.equal(Object.values(grouped).flat().length, 1);
});

test('an artifact that never resolves is not shown as an empty card', () => {
  const grouped = groupArtifactsByMessage({
    messages: [message('m1', '<artifact-ref id="missing" />')],
    records: [],
  });

  assert.deepEqual(grouped, {});

  const blank = groupArtifactsByMessage({
    messages: [message('m1', '<artifact-ref id="a1" />')],
    records: [record('a1', { markdown: '   ' })],
  });

  assert.deepEqual(blank, {});
});

test('a conversation stops at the artifact cap', () => {
  const ids = Array.from({ length: 30 }, (_, index) => `a${index}`);
  const content = ids.map(id => `<artifact-ref id="${id}" />`).join('');
  const grouped = groupArtifactsByMessage({
    messages: [message('m1', content)],
    records: ids.map(id => record(id)),
  });

  assert.equal(Object.values(grouped).flat().length, 24);
});
