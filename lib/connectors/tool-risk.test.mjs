import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyConnectorToolRisk } from './tool-risk.ts';

test('classifies explicit read verbs in the tool name as read-only', () => {
  for (const name of ['search', 'list_issues', 'get-user', 'fetch_page', 'query_logs', 'whoami']) {
    assert.equal(classifyConnectorToolRisk(name, ''), 'read-only', name);
  }
});

test('classifies mutation verbs as state-changing even with read-like prefixes', () => {
  for (const name of ['delete_user', 'create_issue', 'send_message', 'issues_add_comment', 'update_status']) {
    assert.equal(classifyConnectorToolRisk(name, ''), 'state-changing', name);
  }
});

test('mutation verbs win over read verbs when both appear', () => {
  assert.equal(
    classifyConnectorToolRisk('search_and_delete', ''),
    'state-changing',
  );
});

test('fails closed to state-changing when nothing matches', () => {
  assert.equal(classifyConnectorToolRisk('sync', ''), 'state-changing');
  assert.equal(classifyConnectorToolRisk('', ''), 'state-changing');
});

test('a clearly read-only description can rescue an ambiguous name', () => {
  assert.equal(
    classifyConnectorToolRisk('records', 'Retrieves records from the workspace. Read-only, does not change anything.'),
    'read-only',
  );
});

test('an explicit mutation verb in the description fails closed over a read-only name', () => {
  assert.equal(
    classifyConnectorToolRisk('search', 'Searches items and can delete saved filters.'),
    'state-changing',
  );
});
