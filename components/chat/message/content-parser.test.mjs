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
  assert.deepEqual(parsed.stepSources['A & "B" < C'], [
    { title: 'example.com', url: 'https://example.com/?a=1&b=2', content: '' },
  ]);
  assert.equal(parsed.cleanContent, 'Answer.');
});

test('hands a step the full results its message already carries', () => {
  const results = [
    { title: 'Article 6', url: 'https://eur-lex.europa.eu/a', content: 'about article 6' },
    { title: 'Annex III', url: 'https://eur-lex.europa.eu/b', content: 'about annex III' },
  ];
  const parsed = extractSearchData(
    [
      `<search-results>${JSON.stringify({ query: 'eu ai act', results })}</search-results>`,
      '<search-loading query="eu ai act article 6" />',
      '<search-sources query="eu ai act article 6" urls="https://eur-lex.europa.eu/b\nhttps://eur-lex.europa.eu/a" />',
      'Answer.',
    ].join('\n'),
  );

  assert.deepEqual(parsed.stepSources['eu ai act article 6'], [results[1], results[0]]);
  assert.deepEqual(parsed.searchData?.results.map((result) => result.url), results.map((result) => result.url));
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
