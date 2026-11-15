// Tests for core/data/accounts.ts, limits.ts, debug.ts and users.ts —
// the grep/sed read patterns of show-account.sh:9-14,
// show-accounts.sh:10-14, rate-limit.sh:19-21,28 and the S5 writers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { bin } from '../../../core/bin.ts';
import {
  accountIds,
  appendAccountRow,
  findAccount,
  setQuotaLimits,
} from '../../../core/data/accounts.ts';
import {
  debugEntries,
  parseDebugLua,
  renderDebugLua,
} from '../../../core/data/debug.ts';
import {
  applyLimit,
  limitValue,
  parseLimitsLua,
  renderLimitsLua,
} from '../../../core/data/limits.ts';
import { accountRowStats, setStatsFlag } from '../../../core/data/users.ts';
import { FIXTURE, installHandler, makeCtx, makeRunner } from '../../helpers.ts';

void test('accountIds', () => {
  assert.deepEqual(accountIds(FIXTURE.accountsLua), ['a1x', 'b2y']);
  assert.deepEqual(accountIds('return {}\n'), []);
  // duplicates preserved, like grep -oP output order
  assert.deepEqual(
    accountIds(
      '{ id="x", contact="c", max_users=1, max_profiles=2 },\n{ id="x", contact="c2", max_users=3, max_profiles=4 },',
    ),
    ['x', 'x'],
  );
});

void test('findAccount', () => {
  const f = findAccount(FIXTURE.accountsLua, 'a1x');
  assert.deepEqual(f, {
    contact: 'a1x@example.com',
    maxProfiles: '20',
    maxUsers: '5',
  });
  assert.equal(findAccount(FIXTURE.accountsLua, 'none'), null);
  // id="a1" must not match id="a1x" (the closing quote anchors it)
  assert.equal(findAccount(FIXTURE.accountsLua, 'a1'), null);
});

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

void test('parseDebugLua', () => {
  const m = parseDebugLua(FIXTURE.debugLua);
  assert.equal(m.get('a1x_liisa'), 1893456000);
  assert.equal(m.has('other'), false);
  // leading whitespace and the exact ' = ' separator (debug-user.sh:28)
  const m2 = parseDebugLua('return {\n\t["u1"] = 5,\n  ["u2"]  = 6,\n}\n');
  assert.equal(m2.get('u1'), 5);
  assert.equal(m2.has('u2'), false); // two spaces before = rejected
});

// ---------- S5 writers ----------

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
  const r = await applyLimit(ctx, 'a1x_matti', '75');
  assert.deepEqual(r, { ok: true });
  // install -m 640 -o root -g _dnsdist tmp limits.lua ran for real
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
  // limits.lua now holds the sorted map incl. the new key
  const written = parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8'));
  assert.equal(written.get('a1x_matti'), '75');
  assert.equal(written.get('a1x_liisa'), '100');
  // .bak removed after successful check-config
  assert.equal(existsSync(`${ctx.limitsLua}.bak`), false);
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
  assert.deepEqual(await applyLimit(ctx, 'a1x_liisa', '0'), { ok: true });
  assert.equal(
    parseLimitsLua(readFileSync(ctx.limitsLua, 'utf8')).has('a1x_liisa'),
    false,
  );
  // _ip 0 is STORED (it disables the per-IP limit) + dnsdist restarts
  assert.deepEqual(await applyLimit(ctx, '_ip', '0'), { ok: true });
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
  assert.deepEqual(await applyLimit(ctx, 'ghost_user', '5'), {
    message: 'no such user: ghost_user',
    ok: false,
  });
  assert.deepEqual(await applyLimit(ctx, '@ghost', '5'), {
    message: 'no such account: ghost',
    ok: false,
  });
  // check-config failure → .bak restored via a second install, kept on disk
  const { calls: calls2, runner: runner2 } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 1 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner2;
  const before = readFileSync(ctx.limitsLua, 'utf8');
  const r = await applyLimit(ctx, 'a1x_matti', '9');
  assert.deepEqual(r, {
    message: 'config check failed, old limits restored',
    ok: false,
  });
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before);
  assert.ok(calls2.filter((c) => c.argv[0] === bin.install).length >= 2);
});

void test('setStatsFlag (set-stats.sh:13,15)', () => {
  const text = FIXTURE.usersLua;
  // on: strip ', stats=false' from the user's lines only
  const on = setStatsFlag(text, 'a1x_matti', false);
  assert.ok(!on.includes('stats=false'));
  assert.ok(on.includes('user="a1x_liisa"'));
  // off: re-add ', stats=false }' at the first ' }' of user lines
  const off = setStatsFlag(on, 'a1x_matti', true);
  assert.ok(
    off.includes(
      'user="a1x_matti", profile="default", dl="d3", path="/p3", sni="s3.example.com", ecs="10.200.2.1/32", acct="a1x", stats=false }',
    ),
  );
  // other users untouched
  assert.ok(
    !off
      .split('\n')
      .find((l) => l.includes('a1x_liisa'))
      ?.includes('stats=false'),
  );
});

void test('setQuotaLimits / appendAccountRow', () => {
  const q = setQuotaLimits(FIXTURE.accountsLua, 'a1x', '9', '30');
  assert.ok(
    q.includes(
      'id="a1x", contact="a1x@example.com", max_users=9, max_profiles=30',
    ),
  );
  assert.ok(
    q.includes(
      'id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10',
    ),
  );
  // appendAccountRow: drop last line, append unindented row + '}'
  const a = appendAccountRow(FIXTURE.accountsLua, 'c3z', 'c@example.com');
  assert.equal(
    a,
    'return {\n  { id="a1x", contact="a1x@example.com", max_users=5, max_profiles=20 },\n  { id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10 },\n{ id="c3z", contact="c@example.com", max_users=5, max_profiles=20 },\n}\n',
  );
  // empty file: $d is a no-op, row + brace appended
  assert.equal(
    appendAccountRow('', 'x1', 'x@e.com'),
    '{ id="x1", contact="x@e.com", max_users=5, max_profiles=20 },\n}\n',
  );
});

void test('debugEntries / renderDebugLua', () => {
  const entries = debugEntries(FIXTURE.debugLua);
  assert.deepEqual(entries, [['a1x_liisa', '1893456000']]);
  const text = renderDebugLua([
    ['u1', '5'],
    ['u2', '007'],
  ]);
  assert.equal(text, 'return {\n  ["u1"] = 5,\n  ["u2"] = 007,\n}\n');
  assert.equal(renderDebugLua([]), 'return {\n}\n');
});

void test('accountRowStats (set-quota.sh:16-17)', () => {
  const s = accountRowStats(FIXTURE.usersLua, 'a1x');
  assert.deepEqual(s, { profiles: 3, users: 2 }); // liisa×2 rows, matti×1
  assert.deepEqual(accountRowStats(FIXTURE.usersLua, 'b2y'), {
    profiles: 1,
    users: 1,
  });
  assert.deepEqual(accountRowStats('', 'a1x'), { profiles: 0, users: 0 });
});
