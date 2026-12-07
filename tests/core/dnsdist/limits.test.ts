// Tests for core/dnsdist/limits.ts — the applyLimit write path and the
// storeLimits read. The limits table is authoritative (roadmap 2(b2-1))
// and C2-2 deleted limits.lua + renderLimitsLua — the store is the only
// data source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  applyLimit,
  limitValue,
  storeLimits,
} from '../../../core/dnsdist/limits.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import {
  fixtureCtx,
  makeCtx,
  makeRunner,
  nonBundleInstalls,
} from '../../helpers.ts';

void test('limitValue', () => {
  const { ctx } = fixtureCtx();
  const l = storeLimits(ctx);
  assert.equal(limitValue(l, 'a1x/liisa'), '100');
  assert.equal(limitValue(l, '@a1x'), '500');
  assert.equal(limitValue(l, 'b2y/anna'), '0'); // "0" is a value, not "no limit"
  assert.equal(limitValue(l, 'missing'), undefined);
  const empty = new Map([['k', '']]);
  assert.equal(limitValue(empty, 'k'), undefined); // '' → no limit
});

void test('storeLimits reads the limits table (roadmap 2 b3-1)', () => {
  const { ctx } = fixtureCtx();
  const l = storeLimits(ctx);
  assert.equal(l.get('a1x/liisa'), '100');
  assert.equal(l.get('@a1x'), '500');
  assert.equal(l.get('_ip'), '50');
  assert.equal(l.get('b2y/anna'), '0'); // "0" survives verbatim
  assert.equal(l.has('missing'), false);
  // ORDER BY scope, acct, user: account rows, then ip, then user rows
  assert.deepEqual([...l.keys()], ['@a1x', '_ip', 'a1x/liisa', 'b2y/anna']);
  // a missing store degrades to an empty set like a missing limits.lua
  const { ctx: ctx2 } = makeCtx({});
  assert.equal(storeLimits(ctx2).size, 0);
});

const auditLog = (ctx: { adminAuditDir: string }): string => {
  try {
    return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  } catch {
    return '';
  }
};

void test('applyLimit sets the store row, audits and republishes the bundle', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await applyLimit(ctx, { acct: 'a1x', kind: 'user', user: 'matti' }, '75');
  // the row is committed in the store — the only data source now
  assert.equal(storeLimits(ctx).get('a1x/matti'), '75');
  // one audit line for the write
  const log = auditLog(ctx);
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / rate-limit a1x\/matti 75\n$/);
  // the old file-authoritative machinery is gone: no .bak, no
  // check-config/dnsdist spawn, no install outside the bundle dir
  assert.equal(
    calls.filter((c) => c.argv.includes('--check-config')).length,
    0,
  );
  assert.equal(calls.filter((c) => c.argv[0] === programPaths.sudo).length, 0);
  assert.equal(nonBundleInstalls(calls, ctx).length, 0);
});

void test('applyLimit bundle-publish failure: error surfaces, audit+DB committed', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1 }),
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    () => applyLimit(ctx, { acct: 'a1x', kind: 'user', user: 'matti' }, '75'),
    /exited with code 1/,
  );
  // commit → audit → publish order: the publish failed but the row and
  // the audit line already landed (the documented drift window)
  assert.equal(storeLimits(ctx).get('a1x/matti'), '75');
  assert.match(auditLog(ctx), / rate-limit a1x\/matti 75\n$/);
});

void test('applyLimit delete / _ip-zero / dnsdist restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  // qps '0' deletes a user key; '00' deletes too (decimal [ ] compare)
  await applyLimit(ctx, { acct: 'a1x', kind: 'user', user: 'liisa' }, '0');
  assert.equal(storeLimits(ctx).has('a1x/liisa'), false);
  await applyLimit(ctx, { acct: 'a1x', kind: 'user', user: 'liisa' }, '00'); // already gone — still fine
  // _ip 0 is STORED (it disables the per-IP limit) + dnsdist restarts
  await applyLimit(ctx, { kind: 'ip' }, '0');
  assert.equal(storeLimits(ctx).get('_ip'), '0');
  const restarts = calls.filter(
    (c) => c.argv[0] === programPaths.systemctl && c.argv.includes('restart'),
  );
  assert.deepEqual(
    restarts.map((c) => c.argv),
    [[programPaths.systemctl, 'restart', 'dnsdist']],
  );
});

void test('applyLimit failures: unknown user/account write nothing', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [programPaths.systemctl]: () => ({}) });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    () => applyLimit(ctx, { acct: 'a1x', kind: 'user', user: 'ghost' }, '5'),
    /no such user: a1x\/ghost/,
  );
  await assert.rejects(
    () => applyLimit(ctx, { acct: 'ghost', kind: 'account' }, '5'),
    /no such account: ghost/,
  );
  // the existence check runs before writeStore — no row, no audit line
  assert.equal(storeLimits(ctx).has('a1x/ghost'), false);
  assert.equal(auditLog(ctx), '');
});
