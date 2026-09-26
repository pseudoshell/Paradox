import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensureArtifactReferences,
  parseArtifactReferences,
  remapArtifactReferences,
  serializeArtifactReference,
} from './reference.ts';

test('idempotently ensures references reported by the artifact event stream', () => {
  const existing = serializeArtifactReference('artifact-1');
  const content = ensureArtifactReferences(`Creating your document.${existing}`, [
    'artifact-1',
    'artifact-2',
    'artifact-2',
  ]);

  const parsed = parseArtifactReferences(content);
  assert.deepEqual(parsed.artifactIds, ['artifact-1', 'artifact-2']);
  assert.equal(parsed.cleanContent, 'Creating your document.');
});

test('extracts unique artifact references and removes markers from visible content', () => {
  const first = serializeArtifactReference('artifact-1');
  const second = serializeArtifactReference('artifact-2');
  const parsed = parseArtifactReferences(`Here is the document.\n${first}${second}${first}`);

  assert.deepEqual(parsed.artifactIds, ['artifact-1', 'artifact-2']);
  assert.equal(parsed.cleanContent, 'Here is the document.');
});

test('remaps artifact references while preserving unrelated markers', () => {
  const content = [
    serializeArtifactReference('artifact-1'),
    serializeArtifactReference('artifact-2'),
  ].join('');
  const remapped = remapArtifactReferences(content, new Map([['artifact-1', 'artifact-copy']]));

  assert.equal(
    remapped,
    `${serializeArtifactReference('artifact-copy')}${serializeArtifactReference('artifact-2')}`,
  );
});

test('fast exit when artifact list is empty', () => {
  const content = 'A'.repeat(50000);
  const start = performance.now();
  for (let i = 0; i < 1000; i++) {
    const result = ensureArtifactReferences(content, []);
    assert.equal(result, content);
  }
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 50, `Expected < 50ms, took ${elapsed}ms`);
});

test('fast exit when artifact set is empty', () => {
  const content = 'Sample streaming text without artifacts';
  const emptySet = new Set();
  const result = ensureArtifactReferences(content, emptySet);
  assert.equal(result, content);
});

test('appends references when content has no existing markers without regex overhead', () => {
  const content = 'Initial response text';
  const result = ensureArtifactReferences(content, ['doc-1', 'doc-2']);
  assert.equal(
    result,
    `Initial response text${serializeArtifactReference('doc-1')}${serializeArtifactReference('doc-2')}`,
  );
  const parsed = parseArtifactReferences(result);
  assert.deepEqual(parsed.artifactIds, ['doc-1', 'doc-2']);
  assert.equal(parsed.cleanContent, 'Initial response text');
});
