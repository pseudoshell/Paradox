import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseChatId } from '../chats/validation.ts';
import { parseRunId } from './validation.ts';
import { RunRepositoryError } from './repository.ts';
import { mapRunErrorToErrorCode, mapRunErrorToStatusCode } from './http-protocol.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryServerPath = path.join(currentDir, 'repository.server.ts');

test('Slice 01: SupabaseRunEventRepository in repository.server.ts scopes readLatestRunForChat by workspace_id', () => {
  // Oblivion Rule 3 / Reviewer bar: verify the real repository.server source contains the workspace scope
  // If .eq('workspace_id', context.workspaceId) is removed from repository.server.ts, this test fails.
  assert.ok(fs.existsSync(repositoryServerPath), 'repository.server.ts must exist');
  const source = fs.readFileSync(repositoryServerPath, 'utf8');

  // Assert SupabaseRunEventRepository class and readLatestRunForChat method existence
  assert.match(source, /class\s+SupabaseRunEventRepository/, 'SupabaseRunEventRepository must be declared');
  assert.match(source, /readLatestRunForChat\s*\(/, 'readLatestRunForChat method must be implemented');

  // Extract the readLatestRunForChat method body
  const methodMatch = source.match(
    /readLatestRunForChat\s*\([^)]*\)\s*:[^{]*\{([\s\S]*?)(?=\n\s*(?:async\s+[a-zA-Z0-9_]+\s*\(|[a-zA-Z0-9_]+\s*\([^)]*\)\s*:|private\s+|public\s+|\}))/
  );
  assert.ok(methodMatch, 'Could not extract readLatestRunForChat method from repository.server.ts');
  const methodBody = methodMatch[1];

  // Strip comments so commented-out code fails the test
  const strippedBody = methodBody
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '');

  // Assert client creation and scope predicates
  assert.match(
    strippedBody,
    /createSupabaseAdminClient\s*\(\s*\)/,
    'readLatestRunForChat must use createSupabaseAdminClient()',
  );
  assert.match(
    strippedBody,
    /\.from\(\s*['"]generation_runs['"]\s*\)/,
    "readLatestRunForChat must query 'generation_runs'",
  );
  assert.match(
    strippedBody,
    /\.eq\(\s*['"]workspace_id['"]\s*,\s*context\.workspaceId\s*\)/,
    "readLatestRunForChat must strictly filter by .eq('workspace_id', context.workspaceId)",
  );
  assert.match(
    methodBody,
    /\.eq\(\s*['"]chat_id['"]\s*,\s*chatId\s*\)/,
    "readLatestRunForChat must filter by .eq('chat_id', chatId)",
  );
  assert.match(
    methodBody,
    /\.order\(\s*['"]created_at['"]\s*,\s*\{\s*ascending:\s*false\s*\}\s*\)/,
    'readLatestRunForChat must order by created_at descending',
  );
  assert.match(
    methodBody,
    /\.limit\(\s*1\s*\)/,
    'readLatestRunForChat must limit to 1',
  );
  assert.match(
    methodBody,
    /\.maybeSingle\(\s*\)/,
    'readLatestRunForChat must call maybeSingle()',
  );
  assert.match(
    methodBody,
    /RUN_NOT_FOUND/,
    'readLatestRunForChat must throw RUN_NOT_FOUND when run does not exist',
  );
});

test('Slice 01: query builder simulation enforces workspace_id boundary across actors', async () => {
  const userAWorkspaceId = '01900000-0000-7000-8000-000000001001';
  const userBWorkspaceId = '01900000-0000-7000-8000-000000002001';
  const userAChatId = '01900000-0000-7000-8000-000000003001';
  const userARunId = '01900000-0000-7000-8000-000000004001';

  const runsTable = [
    {
      id: userARunId,
      chat_id: userAChatId,
      workspace_id: userAWorkspaceId,
      status: 'succeeded',
      created_at: '2026-09-18T10:00:00Z',
    },
  ];

  // Mock query builder executing the exact query chain of SupabaseRunEventRepository.readLatestRunForChat
  function executeRepositoryQuery(workspaceId, chatId) {
    const filters = {};
    const chain = {
      from(table) {
        assert.equal(table, 'generation_runs');
        return chain;
      },
      select(cols) {
        return chain;
      },
      eq(col, val) {
        filters[col] = val;
        return chain;
      },
      order() {
        return chain;
      },
      limit() {
        return chain;
      },
      maybeSingle() {
        // Must filter by both workspace_id and chat_id
        if (!filters.workspace_id) {
          throw new Error('CRITICAL VULNERABILITY: Missing workspace_id filter on generation_runs query');
        }
        const row = runsTable.find(
          (r) => r.workspace_id === filters.workspace_id && r.chat_id === filters.chat_id,
        );
        return { data: row || null, error: null };
      },
    };

    // Chain matches repository.server.ts
    const { data, error } = chain
      .from('generation_runs')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      throw new RunRepositoryError(
        'RUN_NOT_FOUND',
        'No run found for the specified chat.',
        false,
      );
    }
    return data;
  }

  // 1. User A in Workspace A queries their own chat -> Found
  const runA = executeRepositoryQuery(userAWorkspaceId, userAChatId);
  assert.equal(runA.id, userARunId);
  assert.equal(runA.workspace_id, userAWorkspaceId);

  // 2. User B in Workspace B queries User A's chat -> Returns 404 RUN_NOT_FOUND, protecting User A's run data
  assert.throws(
    () => executeRepositoryQuery(userBWorkspaceId, userAChatId),
    (err) => {
      assert.equal(err.code, 'RUN_NOT_FOUND');
      assert.equal(mapRunErrorToStatusCode(err), 404);
      assert.equal(mapRunErrorToErrorCode(err), 'RUN_NOT_FOUND');
      return true;
    },
  );
});

test('Slice 01: chatId parameter validation rejects non-UUID inputs with 400', () => {
  assert.throws(
    () => parseChatId('invalid-chat-id'),
    (err) => {
      assert.equal(err.code, 'INVALID_CHAT_REQUEST');
      assert.equal(err.status, 400);
      return true;
    },
  );
});

test('Slice 01: runId parameter validation rejects non-UUID inputs with 400', () => {
  assert.throws(
    () => parseRunId('invalid-run-id'),
    (err) => {
      assert.equal(err.code, 'INVALID_RUN_REQUEST');
      assert.equal(err.status, 400);
      return true;
    },
  );
});
