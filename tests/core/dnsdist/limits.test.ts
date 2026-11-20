// Tests for core/dnsdist/limits.ts — the rate-limit.sh:19-21,28 read
// patterns and the applyLimit write path (store row → audit → scoped
// limits.lua publish since roadmap 2(b2-1)).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  applyLimit,
  limitValue,
  parseLimitsLua,
  renderLimitsLua,
  storeLimits,
} from '../../../core/dnsdist/limits.ts';
import { bin } from '../../../core/runtime/bin.ts';
import {
  FIXTURE,
  fixtureCtx,
  installHandler,
  makeCtx,
  makeRunner,
  seedStore,
} from '../../helpers.ts';

void test('parseLimitsLua', () => {
  const l = parseLimitsLua(FIXTURE.limitsLua);
  assert.equal(l.get('a1x_liisa'), '100');
  assert.equal(l.get('@a1x'), '500');
  assert.equal(l.get('_ip'), '50');
  assert.equal(l.get('b2y_anna'), '0');
  assert.equal(l.has('missing'), false);
});

void test('parseLimitsLua edge shapes (rate-limit.sh:19-21 sed)', () => {
  const l = parseLimitsLua(
    [
      'return {',
      '  spaced   =   42,', // spaces around = allowed
      'no_comma = 7', // missing comma → ignored
      'bad = x,', // non-digit value → ignored
      'empty = ,', // empty value captured as ''
      ' = 5,', // empty key → read-resplit: key '5', value ''
      ' = ,', // fully empty key → bash bad-subscript, nothing stored
      '  ["@acct9"] = 9,', // account form
      '  ["@bad_name"] = 1,', // underscore NOT allowed in @ form → ignored
      'Upper = 3,', // uppercase key → ignored by [a-z0-9_]*
      '}',
    ].join('\n'),
  );
  assert.equal(l.get('spaced'), '42');
  assert.equal(l.has('no_comma'), false);
  assert.equal(l.has('bad'), false);
  assert.equal(l.get('empty'), '');
  assert.equal(l.get('5'), ''); // ' = 5,' resplit, NOT key ''
  assert.equal(l.has(''), false); // ' = ,' stored nothing
  assert.equal(l.get('@acct9'), '9');
  assert.equal(l.has('@bad_name'), false);
  assert.equal(l.has('Upper'), false);
});

void test('limitValue', () => {
  const l = parseLimitsLua(FIXTURE.limitsLua);
  assert.equal(limitValue(l, 'a1x_liisa'), '100');
  assert.equal(limitValue(l, '@a1x'), '500');
  assert.equal(limitValue(l, 'b2y_anna'), '0'); // "0" is a value, not "no limit"
  assert.equal(limitValue(l, 'missing'), undefined);
  const empty = parseLimitsLua('k = ,\n');
  assert.equal(limitValue(empty, 'k'), undefined); // '' → no limit
});

void test('storeLimits reads the limits table (roadmap 2 b3-1)', () => {
  const { ctx } = fixtureCtx();
  const l = storeLimits(ctx);
  assert.equal(l.get('a1x_liisa'), '100');
  assert.equal(l.get('@a1x'), '500');
  assert.equal(l.get('_ip'), '50');
  assert.equal(l.get('b2y_anna'), '0'); // "0" survives verbatim
  assert.equal(l.has('missing'), false);
  // key order like the file's sorted render (ORDER BY key)
  assert.deepEqual([...l.keys()], ['@a1x', '_ip', 'a1x_liisa', 'b2y_anna']);
  // a missing store degrades to an empty set like a missing limits.lua
  const { ctx: ctx2 } = makeCtx({});
  assert.equal(storeLimits(ctx2).size, 0);
});

void test('renderLimitsLua (rate-limit.sh:42-48)', () => {
  const m = new Map([
    ['b2y_anna', '0'],
    ['@a1x', '500'],
    ['a1x_liisa', '100'],
    ['_ip', '50'],
    ['', '9'], // empty key skipped by [ -n "$k" ]
  ]);
  const text = renderLimitsLua(m);
  assert.equal(
    text,
    'return {\n  ["@a1x"] = 500,\n  _ip = 50,\n  a1x_liisa = 100,\n  b2y_anna = 0,\n}\n',
  );
  // sort order: @a1x < _ip < a1x_liisa < b2y_anna (byte order, C locale)
  assert.deepEqual([...parseLimitsLua(text).keys()].sort(), [
    '@a1x',
    '_ip',
    'a1x_liisa',
    'b2y_anna',
  ]);
  assert.equal(renderLimitsLua(new Map()), 'return {\n}\n');
});

const auditLog = (ctx: { adminAuditDir: string }): string => {
  try {
    return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  } catch {
    return '';
  }
};

void test('applyLimit sets the store row, audits and publishes limits.lua', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({ [bin.systemctl]: () => ({}) });
  ctx.runner = runner;
  await applyLimit(ctx, 'a1x_matti', '75');
  // the row is committed in the store…
  assert.equal(storeLimits(ctx).get('a1x_matti'), '75');
  // …and limits.lua is the canonical render of the committed rows
  assert.equal(
    readFileSync(ctx.limitsLua, 'utf8'),
    'return {\n' +
      '  ["@a1x"] = 500,\n' +
      '  _ip = 50,\n' +
      '  a1x_liisa = 100,\n' +
      '  a1x_matti = 75,\n' +
      '  b2y_anna = 0,\n' +
      '}\n',
  );
  // one audit line for the write
  const log = auditLog(ctx);
  assert.equal(log.trimEnd().split('\n').length, 1);
  assert.match(log, / rate-limit a1x_matti 75\n$/);
  // the old file-authoritative machinery is gone: no .bak, no
  // check-config/dnsdist spawn, no install for an existing file
  assert.equal(existsSync(`${ctx.limitsLua}.bak`), false);
  assert.equal(
    calls.filter((c) => c.argv.includes('--check-config')).length,
    0,
  );
  assert.equal(calls.filter((c) => c.argv[0] === bin.sudo).length, 0);
  assert.equal(calls.filter((c) => c.argv[0] === bin.install).length, 0);
});

void test('applyLimit create case installs 640 root:_dnsdist', async () => {
  const { ctx } = makeCtx({
    usersLua: FIXTURE.usersLua,
  }); // no limitsLua → the publish create path (installAs)
  seedStore(ctx);
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  await applyLimit(ctx, 'a1x_matti', '75');
  const installs = calls.filter((c) => c.argv[0] === bin.install);
  assert.equal(installs.length, 1);
  assert.deepEqual(installs[0].argv.slice(1, 7), [
    '-m',
    '640',
    '-o',
    'root',
    '-g',
    '_dnsdist',
  ]);
  assert.equal(installs[0].argv.at(-1), ctx.limitsLua);
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).get('a1x_matti'),
    '75',
  );
});

void test('applyLimit install failure: error surfaces, audit+DB committed', async () => {
  const { ctx } = makeCtx({
    usersLua: FIXTURE.usersLua,
  }); // no limitsLua → install path
  seedStore(ctx);
  const { runner } = makeRunner({
    [bin.install]: () => ({ code: 1 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  await assert.rejects(
    () => applyLimit(ctx, 'a1x_matti', '75'),
    /exited with code 1/,
  );
  assert.equal(existsSync(ctx.limitsLua), false);
  // commit → audit → publish order: the publish failed but the row and
  // the audit line already landed (the documented drift window)
  assert.equal(storeLimits(ctx).get('a1x_matti'), '75');
  assert.match(auditLog(ctx), / rate-limit a1x_matti 75\n$/);
});

void test('applyLimit delete / _ip-zero / dnsdist restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({ [bin.systemctl]: () => ({}) });
  ctx.runner = runner;
  // qps '0' deletes a user key; '00' deletes too (decimal [ ] compare)
  await applyLimit(ctx, 'a1x_liisa', '0');
  assert.equal(storeLimits(ctx).has('a1x_liisa'), false);
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).has('a1x_liisa'),
    false,
  );
  await applyLimit(ctx, 'a1x_liisa', '00'); // already gone — still fine
  // _ip 0 is STORED (it disables the per-IP limit) + dnsdist restarts
  await applyLimit(ctx, '_ip', '0');
  assert.equal(storeLimits(ctx).get('_ip'), '0');
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).get('_ip'),
    '0',
  );
  const restarts = calls.filter(
    (c) => c.argv[0] === bin.systemctl && c.argv.includes('restart'),
  );
  assert.deepEqual(
    restarts.map((c) => c.argv),
    [[bin.systemctl, 'restart', 'dnsdist']],
  );
});

void test('applyLimit failures: unknown user/account write nothing', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({ [bin.systemctl]: () => ({}) });
  ctx.runner = runner;
  await assert.rejects(
    () => applyLimit(ctx, 'ghost_user', '5'),
    /no such user: ghost_user/,
  );
  await assert.rejects(
    () => applyLimit(ctx, '@ghost', '5'),
    /no such account: ghost/,
  );
  // the existence check runs before writeStore — no row, no audit line
  assert.equal(storeLimits(ctx).has('ghost_user'), false);
  assert.equal(auditLog(ctx), '');
});
