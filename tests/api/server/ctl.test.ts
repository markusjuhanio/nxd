import assert from 'node:assert/strict';
// tests/api/server/ctl.test.ts — ctl() against a fake Runner: no real
// sudo/node spawn. Success parses stdout as JSON; a non-zero exit either
// propagates the api-ctl { error } payload as NxdError or throws the
// generic 'failed'/'unexpected error'.
import test from 'node:test';

import { ctl } from '../../../api/server/ctl.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { makeRunner, programPaths } from '../../helpers.ts';

void test('ctl returns parsed stdout on exit 0', async () => {
  const { calls, runner } = makeRunner({
    [programPaths.sudo]: () => ({ stdout: '{"account":"a1x"}\n' }),
  });
  const result = await ctl('getAccount', ['a1x'], runner);
  assert.deepEqual(result, { account: 'a1x' });
  assert.deepEqual(calls[0]?.argv, [
    programPaths.sudo,
    '-n',
    '/usr/bin/node',
    '/opt/nxd/commands/api/api-ctl.ts',
    'getAccount',
    'a1x',
  ]);
});

void test('ctl propagates the api-ctl error payload as NxdError', async () => {
  const { runner } = makeRunner({
    [programPaths.sudo]: () => ({
      code: 1,
      stdout:
        '{"error":{"kind":"not-found","message":"unknown account: a1x"}}\n',
    }),
  });
  await assert.rejects(ctl('getAccount', ['a1x'], runner), (err) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    assert.equal(err.message, 'unknown account: a1x');
    return true;
  });
});

void test('ctl throws generic error on plain failure', async () => {
  const { runner } = makeRunner({
    [programPaths.sudo]: () => ({ code: 1, stderr: 'boom' }),
  });
  await assert.rejects(ctl('getAccount', ['a1x'], runner), (err) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'failed');
    assert.equal(err.message, 'unexpected error');
    return true;
  });
});

void test('ctl throws generic error on garbage stdout', async () => {
  const { runner } = makeRunner({
    [programPaths.sudo]: () => ({ code: 1, stdout: 'not json' }),
  });
  await assert.rejects(ctl('getAccount', ['a1x'], runner), (err) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'failed');
    assert.equal(err.message, 'unexpected error');
    return true;
  });
});
