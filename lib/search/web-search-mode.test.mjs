import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEB_SEARCH_MODE,
  parseWebSearchMode,
  webSearchModeAllowsTools,
  webSearchModeFromPreference,
} from './web-search-mode.ts';

test('Web search defaults to auto so the model decides when to search', () => {
  assert.equal(DEFAULT_WEB_SEARCH_MODE, 'auto');
  assert.equal(parseWebSearchMode(undefined), 'auto');
  assert.equal(parseWebSearchMode(null), 'auto');
  assert.equal(parseWebSearchMode(''), 'auto');
});

test('A request with no header still gets search tools', () => {
  assert.equal(webSearchModeAllowsTools(parseWebSearchMode(undefined)), true);
});

test('Only an explicit opt-out withholds search tools', () => {
  assert.equal(parseWebSearchMode('off'), 'off');
  assert.equal(webSearchModeAllowsTools('off'), false);
  assert.equal(webSearchModeAllowsTools('auto'), true);
});

test('An unrecognised mode falls back to auto rather than losing search', () => {
  for (const value of ['OFF', 'false', '0', 'on', 'auto ', 'disabled']) {
    assert.equal(parseWebSearchMode(value), 'auto', `${value} should resolve to auto`);
  }
});

test('The composer preference maps onto the wire value', () => {
  assert.equal(webSearchModeFromPreference(true), 'auto');
  assert.equal(webSearchModeFromPreference(false), 'off');
});
