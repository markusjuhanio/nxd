// Tests for core/pihole/* — own_args resolution (own-domains.inc:24-51),
// own_list SQL + own_show_name (own-domains.inc:64,141-144) and the
// clientGroups argv (show-user.sh:19-21).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientGroups } from '../../core/pihole/db.ts';
import { ownList, resolveOwnTarget } from '../../core/pihole/own-domains.ts';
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
