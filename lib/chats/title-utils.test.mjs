import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChatTitle, isBranchSession } from './title-utils.ts';

test('cleanChatTitle strips single and repeated branch suffixes', () => {
  assert.equal(cleanChatTitle('Model identity inquiry'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry (branch)'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry (branch) (branch)'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry (branch) (branch) (branch)'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry (branched)'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry [branch]'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('Model identity inquiry(branch)'), 'Model identity inquiry');
  assert.equal(cleanChatTitle('(branch)'), 'Branch');
  assert.equal(cleanChatTitle(''), 'Branch');
  assert.equal(cleanChatTitle(null), 'Branch');
});

test('isBranchSession detects cloud parentChatId and title markers', () => {
  assert.equal(isBranchSession({ title: 'New Chat', parentChatId: '01900000-0000-7000-8000-000000002004' }), true);
  assert.equal(isBranchSession({ title: 'New Chat (branch)', parentChatId: null }), true);
  assert.equal(isBranchSession({ title: 'New Chat (branch) (branch)' }), true);
  assert.equal(isBranchSession({ title: 'New Chat', parentChatId: null }), false);
});
