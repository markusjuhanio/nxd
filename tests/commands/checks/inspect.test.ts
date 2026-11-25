// Tests for commands/checks/inspect.ts — output/exit through runMain
// on the cdb bundle fixtures (getInspect's typed data is in
// tests/core/checks/profile.test.ts).

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/inspect.ts';
import { localHm, padRight } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  ownRows,
  seedBundle,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// %-10s label rows like the other checks commands
const irow = (label: string, value: string): string =>
  `  ${padRight(label, 10)} · ${value}\n`;

const DEBUG_UNTIL = 1893456000; // FIXTURE.debug's a1x_liisa epoch
const debugText = `until ${localHm(DEBUG_UNTIL * 1000)}`;

void test('inspect usage errors', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: inspect <user> [profile]\n');
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'x'], r2.io),
    1,
  );
  assert.equal(stderrText(r2.err), 'usage: inspect <user> [profile]\n');
  const r3 = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', ''], r3.io), 1);
  assert.equal(stderrText(r3.err), 'usage: inspect <user> [profile]\n');
});

void test('inspect not-found and invalid', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const r1 = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], r1.io), 1);
  assert.equal(stderrText(r1.err), 'user not found: ghost\n');
  const r2 = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', 'nosuch'], r2.io), 1);
  assert.equal(stderrText(r2.err), 'profile not found: a1x_liisa/nosuch\n');
  const r3 = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', 'BAD!'], r3.io), 1);
  assert.equal(stderrText(r3.err), 'invalid name: BAD!\n');
});

void test('inspect every profile of a user', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    'inspect a1x_liisa\n' +
      '\ndefault\n' +
      irow('categories', 'ads, threat') +
      irow('own rules', '0') +
      irow('account', 'a1x') +
      irow('limits', 'user 100 qps · account 500 qps') +
      irow('debug', debugText) +
      irow('stats', 'on') +
      irow('threats', 'on') +
      '\nkids\n' +
      irow(
        'categories',
        'ads, adult, bypass, dyndns, gambling, nosafesearch, piracy, threat',
      ) +
      irow('own rules', '0') +
      irow('account', 'a1x') +
      irow('limits', 'user 100 qps · account 500 qps') +
      irow('debug', debugText) +
      irow('stats', 'on') +
      irow('threats', 'on') +
      '\nwhitelist · 0\n',
  );
});

void test('inspect one profile', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', 'kids'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.startsWith('inspect a1x_liisa\n\nkids\n'));
  assert.ok(!text.includes('\ndefault\n'));
});

void test('inspect stats-off user shows off/none/0 rows', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_matti'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes(irow('stats', 'off')));
  assert.ok(text.includes(irow('limits', 'user none · account 500 qps')));
  assert.ok(text.includes(irow('debug', 'off')));
});

void test('inspect own rules print as indented lines', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      action: 'deny',
      comment: '',
      kind: 'regex',
      level: 'profile',
      name: 'bad.example.com',
      target: 'a1x_liisa/default',
    },
    {
      action: 'allow',
      comment: '',
      kind: 'exact',
      level: 'user',
      name: 'ok.example.com',
      target: 'a1x_liisa',
    },
  ]);
  seedBundle(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', 'default'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes(irow('own rules', '2')));
  assert.ok(text.includes('    deny *.bad.example.com\n'));
  assert.ok(text.includes('    allow ok.example.com\n'));
});

void test('inspect splits whitelist allows into their own block', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||nxd.fi^\nwl-bare.example.com\n',
  );
  ownRows(ctx, [
    {
      action: 'deny',
      comment: '',
      kind: 'regex',
      level: 'profile',
      name: 'bad.example.com',
      target: 'a1x_liisa/default',
    },
    {
      action: 'allow',
      comment: '',
      kind: 'exact',
      level: 'user',
      name: 'ok.example.com',
      target: 'a1x_liisa',
    },
  ]);
  seedBundle(ctx);
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa', 'default'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes(irow('own rules', '2')));
  assert.ok(text.includes('    deny *.bad.example.com\n'));
  assert.ok(text.includes('    allow ok.example.com\n'));
  assert.ok(text.includes('\nwhitelist · 2\n'));
  assert.ok(text.includes('    allow *.nxd.fi\n'));
  assert.ok(text.includes('    allow wl-bare.example.com\n'));
  const wlIdx = text.indexOf('whitelist · 2');
  assert.ok(!text.slice(0, wlIdx).includes('*.nxd.fi'));
  assert.ok(!text.slice(0, wlIdx).includes('wl-bare.example.com'));
  assert.ok(wlIdx < text.indexOf('    allow *.nxd.fi\n'));
  assert.ok(wlIdx < text.indexOf('    allow wl-bare.example.com\n'));
});

void test('inspect missing record', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { users: [] });
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x_liisa'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.includes('\ndefault\n'));
  assert.ok(text.includes('\nkids\n'));
  assert.equal(
    text.split(irow('record', 'missing')).length - 1,
    2, // one per profile
  );
});
