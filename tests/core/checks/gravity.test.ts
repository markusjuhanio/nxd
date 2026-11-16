// Tests for core/checks/gravity.ts — gravity.inc:3-11 port.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gravityStatus } from '../../../core/checks/gravity.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

const NOW = 1_700_000_000;

const withGrv = async (stdout: string, nowSec = NOW) => {
  const { ctx } = makeCtx();
  const { runner } = makeRunner({
    [bin.piholeFtl]: () => ({ stdout }),
  });
  ctx.runner = runner;
  return gravityStatus(ctx, nowSec);
};

void test('gravityStatus fresh and late', async () => {
  // 5 h old, 1.5M domains → "5h ago · 1.5M domains"
  assert.deepEqual(await withGrv(`${NOW - 5 * 3600}|1500000\n`), {
    late: false,
    text: '5h ago · 1.5M domains',
  });
  // >12 h → LATE flag + late
  assert.deepEqual(await withGrv(`${NOW - 13 * 3600}|1500000\n`), {
    late: true,
    text: '13h ago · 1.5M domains · LATE',
  });
  // fractional hours truncate like $(( ))
  assert.equal(
    (await withGrv(`${NOW - 5 * 3600 - 3500}|2500000\n`)).text,
    '5h ago · 2.5M domains',
  );
});

void test('gravityStatus bad/missing values → unknown', async () => {
  assert.deepEqual(await withGrv(''), { late: true, text: 'unknown' });
  assert.deepEqual(await withGrv('abc|100\n'), { late: true, text: 'unknown' });
  // awk -v n coercion: '1500000x' reads 1.5 like awk would
  assert.equal(
    (await withGrv(`${NOW - 3600}|1500000x\n`)).text,
    '1h ago · 1.5M domains',
  );
  // spawn failure → '' → unknown (stderr ignored like 2>/dev/null)
  const { ctx } = makeCtx();
  const { runner } = makeRunner({
    [bin.piholeFtl]: () => ({ code: 1, stderr: 'no db', stdout: '' }),
  });
  ctx.runner = runner;
  assert.deepEqual(await gravityStatus(ctx, NOW), {
    late: true,
    text: 'unknown',
  });
});
