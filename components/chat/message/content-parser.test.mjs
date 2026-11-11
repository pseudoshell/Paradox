import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSearchData, parseSearchLoadingBlocks } from './content-parser.ts';

const MARKERS = [
  '<search-loading query="eu ai act article 6" />',
  '<search-sources query="eu ai act article 6" urls="https://eur-lex.europa.eu/a\nhttps://ey.com/b" />',
  '<search-loading query="AI Act Annex III" />',
  'The short answer is Article 6.',
].join('\n');

test('attaches a search step to the sites it found', () => {
  const parsed = parseSearchLoadingBlocks(MARKERS);

  assert.deepEqual(parsed.toolSteps, ['eu ai act article 6', 'AI Act Annex III']);
  assert.deepEqual(parsed.stepSources, {
    'eu ai act article 6': ['https://eur-lex.europa.eu/a', 'https://ey.com/b'],
  });
  assert.ok(!parsed.cleanContent.includes('search-sources'));
  assert.ok(parsed.cleanContent.includes('The short answer is Article 6.'));
});

test('keeps repeated sites once when a step reports them twice', () => {
  const parsed = parseSearchLoadingBlocks(
    [
      '<search-loading query="repeated" />',
      '<search-sources query="repeated" urls="https://eur-lex.europa.eu/a" />',
      '<search-sources query="repeated" urls="https://eur-lex.europa.eu/a\nhttps://ey.com/b" />',
    ].join('\n'),
  );

  assert.deepEqual(parsed.stepSources.repeated, [
    'https://eur-lex.europa.eu/a',
    'https://ey.com/b',
  ]);
});

test('decodes escaped query text so a step matches its sources', () => {
  const parsed = extractPriceMarkers();

  assert.deepEqual(parsed.toolSteps, ['A & "B" < C']);
  assert.deepEqual(parsed.stepSources['A & "B" < C'], ['https://example.com/?a=1&b=2']);
  assert.equal(parsed.cleanContent, 'Answer.');
});

function extractPriceMarkers() {
  return extractSearchData(
    [
      '<search-loading query="A &amp; &quot;B&quot; &lt; C" />',
      '<search-sources query="A &amp; &quot;B&quot; &lt; C" urls="https://example.com/?a=1&amp;b=2" />',
      'Answer.',
    ].join('\n'),
  );
}
