import assert from 'node:assert/strict';
import { test } from 'node:test';

import { apiCtl } from '../../api/ctl.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { bin, makeRunner } from '../helpers.ts';

void test('apiCtl runs api-ctl through sudo and parses JSON', async () => {
  const { calls, runner } = makeRunner({
    [bin.sudo]: () => ({ stdout: '{"ok":true}\n' }),
  });

  const data = await apiCtl('check', runner);

  assert.deepEqual(data, { ok: true });
  assert.deepEqual(calls[0]?.argv, [
    bin.sudo,
    '-n',
    '/usr/bin/node',
    '/opt/nxd/commands/api/api-ctl.ts',
    'check',
  ]);
});

void test('apiCtl hides child stderr on failure', async () => {
  const { runner } = makeRunner({
    [bin.sudo]: () => ({ code: 1, stderr: 'secret detail' }),
  });

  await assert.rejects(apiCtl('check', runner), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'failed');
    assert.equal(err.message, 'api-ctl failed');
    assert.equal(err.message.includes('secret detail'), false);
    return true;
  });
});
