import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createRepositoryDouble,
  UnexpectedRepositoryCallError,
} from './repository-double.ts';

test('delegates repository behavior to the configured test handler', async () => {
  const calls = [];
  const repository = createRepositoryDouble('ExampleRepository', {
    async read(id) {
      calls.push(id);
      return { id };
    },
  });

  assert.deepEqual(await repository.read('record-1'), { id: 'record-1' });
  assert.deepEqual(calls, ['record-1']);
});

test('fails fast when a test invokes an unconfigured repository method', async () => {
  const repository = createRepositoryDouble('ExampleRepository');

  await assert.rejects(
    repository.write({ value: 1 }),
    (error) => {
      assert.ok(error instanceof UnexpectedRepositoryCallError);
      assert.equal(error.repositoryName, 'ExampleRepository');
      assert.equal(error.methodName, 'write');
      return true;
    },
  );
});

test('keeps configured handlers isolated between test doubles', async () => {
  const first = createRepositoryDouble('ExampleRepository', {
    async read() {
      return 'first';
    },
  });
  const second = createRepositoryDouble('ExampleRepository', {
    async read() {
      return 'second';
    },
  });

  assert.equal(await first.read(), 'first');
  assert.equal(await second.read(), 'second');
});
