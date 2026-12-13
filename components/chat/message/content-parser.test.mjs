import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSearchData } from './content-parser.ts';

const resultsBlock = (query, results) => `<search-results>${JSON.stringify({ query, results })}</search-results>`;

const ARTICLE_6 = { title: 'Article 6', url: 'https://eur-lex.europa.eu/a', content: 'about article 6' };
const ANNEX_III = { title: 'Annex III', url: 'https://eur-lex.europa.eu/b', content: 'about annex III' };
const EXPLAINER = { title: 'Explainer', url: 'https://ey.com/ai-act', content: 'plain english' };

test('hands a search step the results its block carried', () => {
  const parsed = extractSearchData([
    '<search-loading query="eu ai act article 6" />',
    resultsBlock('eu ai act article 6', [ARTICLE_6, ANNEX_III]),
    '<search-loading query="ai act explainer" />',
    resultsBlock('ai act explainer', [EXPLAINER]),
    'The short answer is Article 6.',
  ].join('\n'));

  assert.deepEqual(parsed.toolSteps, ['eu ai act article 6', 'ai act explainer']);
  assert.deepEqual(parsed.stepSources['eu ai act article 6'], [ARTICLE_6, ANNEX_III]);
  assert.deepEqual(parsed.stepSources['ai act explainer'], [EXPLAINER]);
  assert.equal(parsed.cleanContent, 'The short answer is Article 6.');
});

test('keeps a repeated result once within a step', () => {
  const parsed = extractSearchData([
    '<search-loading query="eu ai act article 6" />',
    resultsBlock('eu ai act article 6', [ARTICLE_6]),
    resultsBlock('eu ai act article 6', [ARTICLE_6, ANNEX_III]),
  ].join('\n'));

  assert.deepEqual(parsed.stepSources['eu ai act article 6'], [ARTICLE_6, ANNEX_III]);
});

test('gives a mapped site the links its block carried', () => {
  const links = [
    { title: 'Ira home', url: 'https://ira.so/', content: 'mapped' },
    { title: 'Ira app', url: 'https://app.ira.so/', content: 'mapped' },
  ];
  const parsed = extractSearchData([
    '<search-loading query="Mapping https://ira.so" />',
    resultsBlock('https://ira.so', links),
  ].join('\n'));

  assert.deepEqual(parsed.toolSteps, ['Mapping https://ira.so']);
  assert.deepEqual(parsed.stepSources['Mapping https://ira.so'], links);
});

test('matches a mapped site however its url was written', () => {
  const page = { title: 'Ira', url: 'https://ira.so/', content: 'mapped' };
  const parsed = extractSearchData([
    '<search-loading query="Mapping ira.so" />',
    resultsBlock('https://www.ira.so/', [page]),
  ].join('\n'));

  assert.deepEqual(parsed.stepSources['Mapping ira.so'].map((source) => source.url), ['https://ira.so/']);
});

test('keeps a mapped site on every step that mapped it', () => {
  const page = { title: 'Ira', url: 'https://ira.so/', content: 'mapped' };
  const parsed = extractSearchData([
    '<search-loading query="Mapping https://ira.so" />',
    '<search-loading query="Mapping ira.so/" />',
    resultsBlock('https://ira.so', [page]),
  ].join('\n'));

  assert.deepEqual(parsed.stepSources['Mapping https://ira.so'].map((source) => source.url), ['https://ira.so/']);
  assert.deepEqual(parsed.stepSources['Mapping ira.so/'].map((source) => source.url), ['https://ira.so/']);
});

test('leaves a page read unattached, since its block is not a search step', () => {
  const page = { title: 'Paper', url: 'https://paperhuddle.com/authors', content: 'page text' };
  const parsed = extractSearchData([
    '<search-loading query="Reading https://paperhuddle.com/authors" />',
    resultsBlock('https://paperhuddle.com/authors', [page]),
  ].join('\n'));

  assert.deepEqual(parsed.toolSteps, ['Reading https://paperhuddle.com/authors']);
  assert.deepEqual(parsed.stepSources, {});
  assert.deepEqual(parsed.searchData?.results, [page]);
});

test('matches an escaped step label to the query its block repeated', () => {
  const parsed = extractSearchData([
    '<search-loading query="A &amp; &quot;B&quot; &lt; C" />',
    resultsBlock('A & "B" < C', [{ title: 'Hits', url: 'https://example.com/?a=1&b=2', content: 'x' }]),
    'Answer.',
  ].join('\n'));

  assert.deepEqual(parsed.toolSteps, ['A & "B" < C']);
  assert.deepEqual(parsed.stepSources['A & "B" < C'].map((source) => source.url), ['https://example.com/?a=1&b=2']);
  assert.equal(parsed.cleanContent, 'Answer.');
});

test('a stored answer keeps its sources, though it never carried a source marker', () => {
  const stored = [
    '<search-loading query="who wrote attention is all you need" />',
    resultsBlock('who wrote attention is all you need', [ARTICLE_6, ANNEX_III]),
    'Eight authors wrote it.',
  ].join('\n');
  const parsed = extractSearchData(stored);

  assert.equal(parsed.stepSources['who wrote attention is all you need'].length, 2);
});

test('strips a stray source marker from an answer that still carries one', () => {
  const parsed = extractSearchData([
    'Let me double-check that.',
    '<search-sources query="noam shazeer openai" urls="https://news.bloomberglaw.com/a\nhttps://www.cnbc.com/b" />',
    'He leads architecture research.',
  ].join('\n'));

  assert.ok(!parsed.cleanContent.includes('search-sources'));
  assert.ok(parsed.cleanContent.includes('Let me double-check that.'));
  assert.ok(parsed.cleanContent.includes('He leads architecture research.'));
});
