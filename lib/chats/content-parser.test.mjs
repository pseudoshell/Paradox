import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSearchData,
  parseSearchLoadingBlocks,
  parseSearchResultsBlocks,
} from '../../components/chat/message/content-parser.ts';

test('extractSearchData: parses single search results block and strips tag', () => {
  const content = `Here is the info:
<search-loading query="latest AI benchmarks" />
<search-results>{"query":"latest AI benchmarks","results":[{"title":"Benchmark 1","url":"https://example.com/bench1","content":"Details 1"}]}</search-results>
Here is the final answer.`;

  const result = extractSearchData(content);

  assert.ok(result.cleanContent.includes('Here is the info:'));
  assert.ok(result.cleanContent.includes('Here is the final answer.'));
  assert.equal(result.cleanContent.includes('<search-results>'), false);
  assert.equal(result.cleanContent.includes('<search-loading'), false);
  assert.deepEqual(result.toolSteps, ['latest AI benchmarks']);
  assert.equal(result.searchLoadingQuery, 'latest AI benchmarks');
  assert.ok(result.searchData);
  assert.equal(result.searchData.query, 'latest AI benchmarks');
  assert.equal(result.searchData.results.length, 1);
  assert.equal(result.searchData.results[0].url, 'https://example.com/bench1');
});

test('extractSearchData: aggregates sources and queries across multiple search tool calls', () => {
  const content = `Analyzing query...
<search-loading query="search 1" />
<search-results>{"query":"search 1","results":[{"title":"Source 1","url":"https://example.com/1","content":"C1"}]}</search-results>
<search-loading query="search 2" />
<search-results>{"query":"search 2","results":[{"title":"Source 2","url":"https://example.com/2","content":"C2"}]}</search-results>
<search-loading query="Reading page 3" />
<search-results>{"query":"https://example.com/3","results":[{"title":"Source 3","url":"https://example.com/3","content":"C3"}]}</search-results>
Final synthesis report.`;

  const result = extractSearchData(content);

  assert.ok(result.cleanContent.includes('Analyzing query...'));
  assert.ok(result.cleanContent.includes('Final synthesis report.'));
  assert.equal(result.cleanContent.includes('<search-results>'), false);
  assert.equal(result.cleanContent.includes('<search-loading'), false);
  assert.deepEqual(result.toolSteps, ['search 1', 'search 2', 'Reading page 3']);
  assert.equal(result.searchLoadingQuery, 'Reading page 3');
  assert.ok(result.searchData);
  assert.equal(result.searchData.query, 'search 1, search 2, https://example.com/3');
  assert.equal(result.searchData.results.length, 3);
  assert.equal(result.searchData.results[0].url, 'https://example.com/1');
  assert.equal(result.searchData.results[1].url, 'https://example.com/2');
  assert.equal(result.searchData.results[2].url, 'https://example.com/3');
});

test('extractSearchData: deduplicates identical URLs returned across multiple searches', () => {
  const content = `
<search-results>{"query":"query 1","results":[{"title":"Source A","url":"https://example.com/a#hash1","content":"First snippet"}]}</search-results>
<search-results>{"query":"query 2","results":[{"title":"Source A Dup","url":"https://example.com/a#hash2","content":"Second snippet"},{"title":"Source B","url":"https://example.com/b","content":"Unique"}]}</search-results>
Text content.`;

  const result = extractSearchData(content);

  assert.equal(result.cleanContent, 'Text content.');
  assert.ok(result.searchData);
  // Hash is stripped by normalizeSourceCollection, so both example.com/a resolve to https://example.com/a and deduplicate
  assert.equal(result.searchData.results.length, 2);
  assert.equal(result.searchData.results[0].url, 'https://example.com/a');
  assert.equal(result.searchData.results[1].url, 'https://example.com/b');
});

test('extractSearchData: survives malformed JSON in one block and parses remaining blocks', () => {
  const content = `
<search-results>{INVALID_JSON}</search-results>
<search-results>{"query":"valid query","results":[{"title":"Valid","url":"https://valid.org/page","content":"Ok"}]}</search-results>
Valid text.`;

  const result = extractSearchData(content);

  assert.equal(result.cleanContent, 'Valid text.');
  assert.ok(result.searchData);
  assert.equal(result.searchData.query, 'valid query');
  assert.equal(result.searchData.results.length, 1);
  assert.equal(result.searchData.results[0].url, 'https://valid.org/page');
});

test('extractSearchData: returns null searchData when no search tags are present', () => {
  const content = 'Plain markdown response without any search tags.';
  const result = extractSearchData(content);

  assert.equal(result.cleanContent, 'Plain markdown response without any search tags.');
  assert.equal(result.searchData, null);
  assert.equal(result.searchLoadingQuery, null);
  assert.deepEqual(result.toolSteps, []);
});

test('extractSearchData: separates the pause marker from the answer text', () => {
  const content = 'I wrote the CSV and was verifying it.\n\n<turn-limit steps="30" budget="30" />';

  const result = extractSearchData(content);

  assert.deepEqual(result.turnLimit, { budget: 30, reason: 'steps', steps: 30 });
  assert.equal(result.cleanContent.includes('<turn-limit'), false);
  assert.ok(result.cleanContent.includes('I wrote the CSV and was verifying it.'));
});

test('extractSearchData: a finished answer carries no pause marker', () => {
  const result = extractSearchData('Done — the file is in /data/home/out.csv.');

  assert.equal(result.turnLimit, null);
});
