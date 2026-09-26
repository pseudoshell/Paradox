import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPerplexitySearchResults,
  findCitations,
  findSearchResults,
} from '../../app/api/chat/_lib/source-utils.ts';

test('findCitations: extracts citation URLs from top-level and nested structures', () => {
  const topLevel = {
    citations: ['https://example.com/alpha', 'https://example.com/beta'],
  };
  assert.deepEqual(findCitations(topLevel), [
    'https://example.com/alpha',
    'https://example.com/beta',
  ]);

  const nested = {
    choices: [
      {
        delta: {
          citations: ['https://example.com/nested'],
        },
      },
    ],
  };
  assert.deepEqual(findCitations(nested), ['https://example.com/nested']);

  assert.equal(findCitations(null), null);
  assert.equal(findCitations({ citations: [123, null] }), null);
});

test('findSearchResults: extracts rich search results from search_results array', () => {
  const chunk = {
    search_results: [
      {
        title: 'Next.js Docs',
        url: 'https://nextjs.org/docs',
        snippet: 'Next.js is a React framework for building full-stack web applications.',
        date: '2026-09-20',
      },
      {
        title: 'Vercel Releases',
        url: 'https://releases.sh/vercel/next-js',
        snippet: 'Next.js v16.2.9 release notes.',
      },
    ],
  };

  const results = findSearchResults(chunk);
  assert.ok(results);
  assert.equal(results.length, 2);
  assert.equal(results[0].title, 'Next.js Docs');
  assert.equal(results[0].url, 'https://nextjs.org/docs');
  assert.equal(
    results[0].content,
    'Next.js is a React framework for building full-stack web applications.',
  );
});

test('findSearchResults: handles field aliases (name, content, text, link)', () => {
  const chunk = {
    web_search_results: [
      {
        name: 'Aliased Title',
        link: 'https://example.com/page',
        text: 'Aliased description text.',
      },
    ],
  };

  const results = findSearchResults(chunk);
  assert.ok(results);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Aliased Title');
  assert.equal(results[0].url, 'https://example.com/page');
  assert.equal(results[0].content, 'Aliased description text.');
});

test('findSearchResults: extracts structured object citations', () => {
  const chunk = {
    citations: [
      {
        title: 'Structured Citation',
        url: 'https://example.com/cite',
        snippet: 'Citation snippet.',
      },
    ],
  };

  const results = findSearchResults(chunk);
  assert.ok(results);
  assert.equal(results[0].title, 'Structured Citation');
  assert.equal(results[0].url, 'https://example.com/cite');
  assert.equal(results[0].content, 'Citation snippet.');
});

test('buildPerplexitySearchResults: prioritizes ordered citations and pairs with rich snippets', () => {
  const orderedCitations = [
    'https://nextjs.org/docs',
    'https://github.com/vercel/next.js',
  ];

  const harvestedSources = new Map([
    [
      'https://nextjs.org/docs',
      {
        title: 'Next.js Documentation',
        content: 'Official Next.js documentation and guides.',
      },
    ],
    [
      'https://github.com/vercel/next.js',
      {
        title: 'vercel/next.js: The React Framework',
        content: '', // Empty snippet from provider
      },
    ],
    [
      'https://en.wikipedia.org/wiki/Next.js',
      {
        title: 'Next.js - Wikipedia',
        content: 'Wikipedia article about Next.js.',
      },
    ],
  ]);

  const results = buildPerplexitySearchResults(orderedCitations, harvestedSources);

  assert.equal(results.length, 3);

  // First item preserves citation order and has rich title and content
  assert.equal(results[0].url, 'https://nextjs.org/docs');
  assert.equal(results[0].title, 'Next.js Documentation');
  assert.equal(results[0].content, 'Official Next.js documentation and guides.');

  // Second item had empty snippet, gets domain + title grounded fallback
  assert.equal(results[1].url, 'https://github.com/vercel/next.js');
  assert.equal(results[1].title, 'vercel/next.js: The React Framework');
  assert.equal(
    results[1].content,
    'Grounded search source from github.com: vercel/next.js: The React Framework',
  );

  // Third item was in harvested sources but not in citations; appended seamlessly
  assert.equal(results[2].url, 'https://en.wikipedia.org/wiki/Next.js');
  assert.equal(results[2].title, 'Next.js - Wikipedia');
  assert.equal(results[2].content, 'Wikipedia article about Next.js.');
});

test('buildPerplexitySearchResults: generates friendly title when no title metadata exists', () => {
  const orderedCitations = ['https://github.com/facebook/react'];
  const harvestedSources = new Map();

  const results = buildPerplexitySearchResults(orderedCitations, harvestedSources);

  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://github.com/facebook/react');
  assert.equal(results[0].title, 'React - github.com');
  assert.equal(results[0].content, 'Grounded search source cited from github.com.');
});
