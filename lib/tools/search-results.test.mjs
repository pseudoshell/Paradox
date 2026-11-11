import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_SEARCH_RESULTS,
  deduplicateResults,
  mergeSearchResults,
  normalizeSearchQueries,
} from './search-results.ts';

const page = (url, title = url) => ({ title, url, content: 'excerpt' });

test('keeps two pages from the same domain', () => {
  const results = deduplicateResults([
    page('https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-6'),
    page('https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-16'),
  ]);

  assert.equal(results.length, 2, 'a primary source often needs more than one page cited');
});

test('drops the exact same page twice', () => {
  const results = deduplicateResults([
    page('https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX%3A02024R1689'),
    page('https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX%3A02024R1689'),
  ]);

  assert.equal(results.length, 1);
});

test('keeps every result a citation can point at', () => {
  const results = deduplicateResults([
    page('https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm'),
    page('https://www.sec.gov/Archives/edgar/data/320193/000032019325000045/aapl-20250927.htm'),
    page('https://www.nature.com/articles/s41586-024-08449-y'),
  ]);

  assert.equal(results.length, 3);
});

test('drops pages a citation could never open', () => {
  const results = deduplicateResults([
    page('http://127.0.0.1:3000/private'),
    page('http://10.0.0.7/internal'),
    page('https://example.com/fine'),
  ]);

  assert.deepEqual(results.map((result) => result.url), ['https://example.com/fine']);
});

test('runs the primary query first and drops repeats and blanks', () => {
  const queries = normalizeSearchQueries('eu ai act article 6', [
    '  ',
    'AI Act high-risk obligations',
    'eu ai act article 6',
    'Article 6 exceptions',
    'a fourth angle that should not run',
  ]);

  assert.deepEqual(queries, [
    'eu ai act article 6',
    'AI Act high-risk obligations',
    'Article 6 exceptions',
  ]);
});

test('merges every query into one citation set, ranking each query fairly', () => {
  const merged = mergeSearchResults([
    [page('https://eur-lex.europa.eu/a'), page('https://eur-lex.europa.eu/b')],
    [page('https://eur-lex.europa.eu/b'), page('https://example.org/explainer')],
  ]);

  assert.deepEqual(merged.map((result) => result.url), [
    'https://eur-lex.europa.eu/a',
    'https://eur-lex.europa.eu/b',
    'https://example.org/explainer',
  ]);
});

test('holds the merged set to the context budget', () => {
  const results = Array.from({ length: MAX_SEARCH_RESULTS + 5 }, (_, index) =>
    page(`https://example.com/page-${index}`),
  );

  assert.equal(mergeSearchResults([results]).length, MAX_SEARCH_RESULTS);
});
