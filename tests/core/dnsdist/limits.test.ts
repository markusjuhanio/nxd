// Tests for core/dnsdist/limits.ts — the rate-limit.sh:19-21,28 read
// patterns and the S5 writers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  applyLimit,
  limitValue,
  parseLimitsLua,
  renderLimitsLua,
} from '../../../core/dnsdist/limits.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { FIXTURE, installHandler, makeCtx, makeRunner } from '../../helpers.ts';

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

void test('applyLimit happy path + messages inputs', async () => {
  const { ctx } = makeCtx({
    accountsLua: FIXTURE.accountsLua,
    limitsLua: FIXTURE.limitsLua,
    usersLua: FIXTURE.usersLua,
  });
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  await applyLimit(ctx, 'a1x_matti', '75'); // resolves void; throws on failure
  // an EXISTING limits.lua is rewritten in place (atomicRewrite) — no
  // install spawn (that's the create case only)
  assert.equal(calls.filter((c) => c.argv[0] === bin.install).length, 0);
  // limits.lua now holds the sorted map incl. the new key
  const written = parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8'));
  assert.equal(written.get('a1x_matti'), '75');
  assert.equal(written.get('a1x_liisa'), '100');
  // .bak removed after successful check-config
  assert.equal(existsSync(`${ctx.limitsLua}.bak`), false);
});

void test('applyLimit create case installs 640 root:_dnsdist', async () => {
  const { ctx } = makeCtx({
    accountsLua: FIXTURE.accountsLua,
    usersLua: FIXTURE.usersLua,
  }); // no limitsLua → the mktemp+install path
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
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

void test('applyLimit install failure surfaces (hidden error #1)', async () => {
  const { ctx } = makeCtx({
    accountsLua: FIXTURE.accountsLua,
    usersLua: FIXTURE.usersLua,
  }); // no limitsLua → install path
  const { runner } = makeRunner({
    [bin.install]: () => ({ code: 1 }),
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // was tolerated: a failed install used to fall through to check-config
  // on the old file and still report success
  await assert.rejects(
    () => applyLimit(ctx, 'a1x_matti', '75'),
    /exited with code 1/,
  );
  assert.equal(existsSync(ctx.limitsLua), false);
});

void test('applyLimit delete / _ip-zero / check-config restore', async () => {
  const { ctx } = makeCtx({
    limitsLua: FIXTURE.limitsLua,
    usersLua: FIXTURE.usersLua,
  });
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // qps '0' deletes a user key; '00' deletes too (decimal [ ] compare)
  await applyLimit(ctx, 'a1x_liisa', '0');
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).has('a1x_liisa'),
    false,
  );
  // _ip 0 is STORED (it disables the per-IP limit) + dnsdist restarts
  await applyLimit(ctx, '_ip', '0');
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).get('_ip'),
    '0',
  );
  assert.ok(calls.some((c) => c.argv[0] === bin.systemctl));
});

void test('applyLimit failures: unknown user, check-config restore', async () => {
  const { ctx } = makeCtx({
    accountsLua: FIXTURE.accountsLua,
    limitsLua: FIXTURE.limitsLua,
    usersLua: FIXTURE.usersLua,
  });
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  await assert.rejects(
    () => applyLimit(ctx, 'ghost_user', '5'),
    /no such user: ghost_user/,
  );
  await assert.rejects(
    () => applyLimit(ctx, '@ghost', '5'),
    /no such account: ghost/,
  );
  // check-config failure → .bak content restored (copyFileSync), kept on
  // disk; the failure throws NxdError now
  const { calls: calls2, runner: runner2 } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 1 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner2;
  const before = readFileSync(ctx.limitsLua, 'utf8');
  await assert.rejects(
    () => applyLimit(ctx, 'a1x_matti', '9'),
    /config check failed, old limits restored/,
  );
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before);
  assert.equal(existsSync(`${ctx.limitsLua}.bak`), true);
  assert.equal(calls2.filter((c) => c.argv[0] === bin.install).length, 0);
});
