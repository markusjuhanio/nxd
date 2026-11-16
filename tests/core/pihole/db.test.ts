// Tests for core/pihole/db.ts — the clientGroups argv
// (show-user.sh:19-21) and piholeExec stdin delivery.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientGroups, piholeExec } from '../../../core/pihole/db.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

const NOW_MS = new Date(2026, 10, 14, 12, 0, 0).getTime();
const PIHOL = '/usr/bin/pihole-FTL';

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
