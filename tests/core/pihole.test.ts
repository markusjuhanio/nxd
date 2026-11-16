// Tests for core/pihole/* — own_args resolution (own-domains.inc:24-51),
// own_list SQL + own_show_name (own-domains.inc:64,141-144), the
// clientGroups argv (show-user.sh:19-21) and the S6 write side
// (own-domains.inc:66-176).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientGroups, piholeExec } from '../../core/pihole/db.ts';
import {
  ownAdd,
  ownDel,
  ownDrop,
  ownHasGroups,
  ownIps,
  ownLinkProfile,
  ownList,
  resolveOwnTarget,
} from '../../core/pihole/own-domains.ts';
import { FIXTURE, makeCtx, makeRunner } from '../helpers.ts';

const NOW_MS = new Date(2026, 10, 14, 12, 0, 0).getTime();
const PIHOL = '/usr/bin/pihole-FTL';
const USAGE = 'usage: test <target>';

void test('resolveOwnTarget account form', () => {
  const { ctx } = makeCtx({ accountsLua: FIXTURE.accountsLua });
  const r = resolveOwnTarget(ctx, ['@a1x'], USAGE);
  assert.equal(r.ok, true);
  assert.equal(r.target.level, 'account');
  assert.equal(r.target.acct, 'a1x');
  assert.equal(r.target.label, '@a1x');
  assert.equal(r.target.hasDomain, false);
  // unknown account
  const r2 = resolveOwnTarget(ctx, ['@none'], USAGE);
  assert.deepEqual(r2, { message: 'unknown account: none', ok: false });
  // invalid name (@ allows only a-z0-9)
  const r3 = resolveOwnTarget(ctx, ['@Bad'], USAGE);
  assert.deepEqual(r3, { message: 'invalid name: Bad', ok: false });
});

void test('resolveOwnTarget user/profile forms', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  // <user> all → user level
  const r1 = resolveOwnTarget(ctx, ['liisa', 'all'], USAGE);
  assert.equal(r1.ok, true);
  assert.equal(r1.target.level, 'user');
  assert.equal(r1.target.usr, 'a1x_liisa');
  assert.equal(r1.target.label, 'a1x_liisa (all profiles)');
  // <user> <profile> → profile level
  const r2 = resolveOwnTarget(ctx, ['liisa', 'kids'], USAGE);
  assert.equal(r2.ok, true);
  assert.equal(r2.target.level, 'profile');
  assert.equal(r2.target.prof, 'kids');
  assert.equal(r2.target.label, 'a1x_liisa/kids');
  // profile not found
  const r3 = resolveOwnTarget(ctx, ['liisa', 'nope'], USAGE);
  assert.deepEqual(r3, {
    message: 'profile not found: a1x_liisa/nope',
    ok: false,
  });
  // user not found (resolve_user passes unknown names through)
  const r4 = resolveOwnTarget(ctx, ['ghost', 'x'], USAGE);
  assert.deepEqual(r4, { message: 'user not found: ghost', ok: false });
  // missing profile arg → usage
  const r5 = resolveOwnTarget(ctx, ['liisa'], USAGE);
  assert.deepEqual(r5, { message: USAGE, ok: false });
  // too many args → usage
  const r6 = resolveOwnTarget(ctx, ['liisa', 'kids', 'a.com', 'b.com'], USAGE);
  assert.deepEqual(r6, { message: USAGE, ok: false });
});

void test('resolveOwnTarget domain arg', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const r = resolveOwnTarget(ctx, ['anna', 'default', '*.Example.COM.'], USAGE);
  assert.equal(r.ok, true);
  assert.equal(r.target.hasDomain, true);
  assert.equal(r.target.domainArg, '*.Example.COM.');
  const dom = r.target.domain;
  assert.ok(dom);
  assert.equal(dom.kind, 'regex');
  assert.equal(dom.name, 'example.com');
  assert.equal(dom.pattern, '(\\.|^)example\\.com$');
  const bad = resolveOwnTarget(ctx, ['anna', 'default', 'not a domain'], USAGE);
  assert.deepEqual(bad, {
    message: 'invalid domain: not a domain',
    ok: false,
  });
});

void test('ownList SQL and own_show_name', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const { calls, runner } = makeRunner({
    [PIHOL]: () => ({
      stdout: 'allow|example.com\ndeny|(\\.|^)bad\\.com$\nallow|plain.org\n',
    }),
  });
  ctx.runner = runner;
  const target = {
    acct: '',
    hasDomain: false,
    label: '',
    level: 'user' as const,
    prof: '',
    usr: 'a1x_liisa',
  };
  const lines = await ownList(ctx, target);
  // sqlite -list '|' → sed 's/|/ /' → 'allow example.com'; the regex-kind
  // row ' (\.|^)bad\.com$' prints as ' *.bad.com' (own_show_name)
  assert.deepEqual(lines, [
    'allow example.com',
    'deny *.bad.com',
    'allow plain.org',
  ]);
  // the SQL carries the level's groups: ua_/ud_ for user level
  const sql = calls[0]?.argv.at(-1) ?? '';
  assert.ok(sql.includes("'ua_a1x_liisa', 'ud_a1x_liisa'"));
});

void test('clientGroups argv and result', async () => {
  const { ctx } = makeCtx({}, NOW_MS);
  const { calls, runner } = makeRunner({
    [PIHOL]: () => ({ stdout: 'Kids,Default\n' }),
  });
  ctx.runner = runner;
  const g = await clientGroups(ctx, '10.200.1.1');
  assert.equal(g, 'Kids,Default');
  const argv = calls[0]?.argv ?? [];
  // show-user.sh:19-21 argv: pihole-FTL sqlite3 -noheader -list
  //   -cmd ".timeout 10000" <db> <sql>  (no -bail for group lookups)
  assert.deepEqual(argv.slice(0, 4), [PIHOL, 'sqlite3', '-noheader', '-list']);
  assert.ok(argv.includes('-cmd'));
  assert.ok(argv.includes('.timeout 10000'));
  assert.ok((argv.at(-1) ?? '').includes("c.ip='10.200.1.1'"));
});

void test('clientGroups failure is soft by default', async () => {
  const { ctx } = makeCtx({}, NOW_MS);
  const { runner } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'db gone\n' }),
  });
  ctx.runner = runner;
  // $(...) semantics: failure → '' (caller prints Default), no throw
  assert.equal(await clientGroups(ctx, '10.1.1.1'), '');
});

// ---------- S6 write side (own-domains.inc:66-176) ----------

const target = (
  level: 'account' | 'profile' | 'user',
  extra: Record<string, string> = {},
  domain = 'example.com',
) => {
  const t = {
    acct: '',
    domain: { kind: 'exact' as const, name: domain, pattern: domain },
    domainArg: domain,
    hasDomain: true,
    label: '',
    level,
    prof: '',
    usr: '',
    ...extra,
  };
  return t;
};

void test('ownIps level filters and allow default/ads split', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  // user level: all of the user's rows; allow keeps default/ads only
  // (a1x_liisa has default 10.200.1.1 + kids 10.200.1.2)
  const u = target('user', {
    label: 'a1x_liisa (all profiles)',
    usr: 'a1x_liisa',
  });
  assert.equal(ownIps(ctx, u, 'deny'), "'10.200.1.1','10.200.1.2'");
  assert.equal(ownIps(ctx, u, 'allow'), "'10.200.1.1'");
  // profile level: that one row only
  const p = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  assert.equal(ownIps(ctx, p, 'allow'), "'10.200.1.2'");
  assert.equal(ownIps(ctx, p, 'deny'), "'10.200.1.2'");
  // account level: acct rows; allow keeps default/ads (matti's row is
  // stats=false but still counts — the filter is on profile only)
  const a = target('account', { acct: 'a1x', label: '@a1x' });
  assert.equal(
    ownIps(ctx, a, 'deny'),
    "'10.200.1.1','10.200.1.2','10.200.2.1'",
  );
  assert.equal(ownIps(ctx, a, 'allow'), "'10.200.1.1','10.200.2.1'");
  // no rows → '' (callers emit IN (''))
  const none = target('account', { acct: 'b2y', label: '@b2y' });
  assert.equal(ownIps(ctx, none, 'deny'), "'10.201.1.1'");
  const ghost = target('user', { label: 'ghost', usr: 'ghost' });
  assert.equal(ownIps(ctx, ghost, 'deny'), '');
});

void test('ownAdd transaction SQL via stdin', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  let txn = '';
  const { calls, runner } = makeRunner({
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '5\n' };
      }
      txn = stdin;
      return {};
    },
  });
  ctx.runner = runner;
  const t = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  const r = await ownAdd(ctx, t, 'deny');
  assert.deepEqual(r, { ok: true });
  // count query: argv carries the SQL, -bail present
  const countArgv = calls[0]?.argv ?? [];
  assert.ok((countArgv.at(-1) ?? '').includes("g.name = 'p_a1x_liisa_kids'"));
  assert.ok(countArgv.includes('-bail'));
  // transaction went to stdin, argv ends at the db path
  const txnArgv = calls[1]?.argv ?? [];
  assert.equal(txnArgv.at(-1), ctx.gravityDb);
  assert.ok(txn.includes('BEGIN;'));
  assert.ok(txn.includes('COMMIT;'));
  // deny exact → type 1; group p_<u>_<p>; comment 'own'; profile row ip
  assert.ok(
    txn.includes(
      "INSERT OR IGNORE INTO \"group\" (name, enabled, description) VALUES ('p_a1x_liisa_kids', 1, 'own domains: a1x_liisa/kids');",
    ),
  );
  assert.ok(txn.includes("SELECT 1, 'example.com', 1, 'own'"));
  assert.ok(txn.includes("c.ip IN ('10.200.1.2')"));
  assert.ok(txn.includes('group_id = 0'));
});

void test('ownAdd rule limit and strict count', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '200\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  const t = target('user', {
    label: 'a1x_liisa (all profiles)',
    usr: 'a1x_liisa',
  });
  const r = await ownAdd(ctx, t, 'allow');
  assert.deepEqual(r, {
    message: 'rule limit reached (200) for a1x_liisa (all profiles)',
    ok: false,
  });
  // a failing count query throws (strict, own_add runs under set -e)
  const { runner: r2 } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'sqlite error\n' }),
  });
  ctx.runner = r2;
  await assert.rejects(ownAdd(ctx, t, 'allow'), /exited with code 1/);
});

void test('ownDel count gate and transaction status', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  // count 0 → false, no transaction issued
  let txns = 0;
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '0\n' };
      }
      txns++;
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await ownDel(ctx, t), false);
  assert.equal(txns, 0);
  // count > 0 → transaction; non-zero txn → false (bash own_del || …)
  const { runner: r2 } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return { code: 1, stderr: 'locked\n' };
    },
  });
  ctx.runner = r2;
  assert.equal(await ownDel(ctx, t), false);
  const { runner: r3 } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return {};
    },
  });
  ctx.runner = r3;
  assert.equal(await ownDel(ctx, t), true);
});

void test('ownHasGroups and ownDrop', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  let dropSql = '';
  const { runner } = makeRunner({
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '2\n' };
      }
      dropSql = stdin;
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await ownHasGroups(ctx, t), true);
  // ownDrop transaction: 4 deletes over aa_/ad_ groups via stdin
  await ownDrop(ctx, t);
  assert.ok(dropSql.includes('BEGIN;'));
  assert.ok(dropSql.includes("'aa_a1x', 'ad_a1x'"));
  assert.ok(dropSql.includes('DELETE FROM "group"'));
  assert.ok(dropSql.includes('COMMIT;'));
  // count 0 → false; spawn failure → false (if-condition parity)
  const { runner: r2 } = makeRunner({
    [PIHOL]: () => ({ stdout: '0\n' }),
  });
  ctx.runner = r2;
  assert.equal(await ownHasGroups(ctx, t), false);
  const { runner: r3 } = makeRunner({
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r3;
  assert.equal(await ownHasGroups(ctx, t), false);
});

void test('ownLinkProfile groups per profile kind', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  let sql = '';
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      sql = argv.at(-1) ?? '';
      return { stdout: '3\n' };
    },
  });
  ctx.runner = runner;
  // kids → no ua_/aa_ allow groups
  assert.equal(await ownLinkProfile(ctx, 'a1x_liisa', 'kids'), 3);
  assert.ok(sql.includes("c.ip = '10.200.1.2'"));
  assert.ok(sql.includes("'p_a1x_liisa_kids', 'ud_a1x_liisa', 'ad_a1x'"));
  assert.ok(!sql.includes("'ua_a1x_liisa'"));
  // default → allow groups added
  assert.equal(await ownLinkProfile(ctx, 'a1x_liisa', 'default'), 3);
  assert.ok(
    sql.includes(
      "'p_a1x_liisa_default', 'ud_a1x_liisa', 'ad_a1x', 'ua_a1x_liisa', 'aa_a1x'",
    ),
  );
  // no matching row / no ecs → 0 without a query
  const { calls, runner: r2 } = makeRunner({});
  ctx.runner = r2;
  assert.equal(await ownLinkProfile(ctx, 'ghost', 'x'), 0);
  assert.equal(calls.length, 0);
});

void test('piholeExec delivers SQL on stdin', async () => {
  const { ctx } = makeCtx({}, NOW_MS);
  let stdinText = '';
  const { calls, runner } = makeRunner({
    [PIHOL]: (_argv, stdin) => {
      stdinText = stdin;
      return { stdout: 'ok\n' };
    },
  });
  ctx.runner = runner;
  const r = await piholeExec(ctx, 'BEGIN;\nCOMMIT;\n', { bail: true });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'ok\n');
  assert.equal(stdinText, 'BEGIN;\nCOMMIT;\n');
  // argv ends at the db path — no sql argument (heredoc parity)
  const argv = calls[0]?.argv ?? [];
  assert.deepEqual(argv.slice(0, 4), [PIHOL, 'sqlite3', '-noheader', '-list']);
  assert.ok(argv.includes('-bail'));
  assert.equal(argv.at(-1), ctx.gravityDb);
});
