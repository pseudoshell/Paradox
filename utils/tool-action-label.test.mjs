import test from 'node:test';
import assert from 'node:assert/strict';
import { formatToolAction } from './tool-action-label.ts';

test('Tool action labels: MCP call indexes and separators are stripped', () => {
  assert.equal(formatToolAction('1_1_notion-ai-search', 'notion'), 'AI search');
  assert.equal(formatToolAction('1_14_notion-fetch', 'notion'), 'Fetch');
  assert.equal(formatToolAction('1_2_yahoofinance_quote', 'yahoofinance'), 'Quote');
});

test('Tool action labels: the integration name never repeats inside its own group', () => {
  assert.equal(formatToolAction('github_create_issue', 'github'), 'Create issue');
  assert.equal(formatToolAction('notion_fetch', 'notion'), 'Fetch');
});

test('Tool action labels: an unprefixed tool keeps its own name', () => {
  assert.equal(formatToolAction('notion'), 'Notion');
  assert.equal(formatToolAction('fetch'), 'Fetch');
  assert.equal(formatToolAction('db_query', 'neon'), 'DB query');
});
