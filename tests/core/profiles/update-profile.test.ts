// Tests for core/profiles/update-profile.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { updateProfileCmd } from '../../../core/profiles/update-profile.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  profileRunner,
  X509_DATE,
  X509_STDOUT,
} from '../../helpers.ts';

const argValue = (argv: string[], name: string): string | undefined =>
  argv[argv.indexOf(name) + 1];

void test('update-profile kids happy path', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-profile.sh:9-12 arg order, :17-23 row+fields, :30-36 uuids,
  // :41 kids failover, :72-81 sign+install, :82-83 echoes
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    outText(out),
    `profile updated for kids\ncertificate valid until: ${X509_DATE}\n`,
  );
  assert.equal(errText(err), '');
  // :30-36 — two uuid lines persisted for the next run
  const state = readFileSync(
    join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'),
    'utf8',
  );
  assert.equal(state.split('\n').length, 3);
  assert.equal(calls.length, 4);
  const cert = join(ctx.caddyAcmeDir, 'example.com');
  const crt = join(cert, 'example.com.crt');
  const smime = calls[0].argv;
  assert.deepEqual(smime.slice(0, 6), [
    bin.openssl,
    'smime',
    '-sign',
    '-nodetach',
    '-outform',
    'der',
  ]);
  assert.equal(argValue(smime, '-signer'), crt);
  assert.equal(argValue(smime, '-inkey'), join(cert, 'example.com.key'));
  assert.equal(argValue(smime, '-certfile'), crt);
  assert.ok(argValue(smime, '-in')?.endsWith('/profile.mobileconfig'));
  assert.ok(argValue(smime, '-out')?.endsWith('/signed.mobileconfig'));
  // :80-81 — install -d 755 then install -m 644 root:root
  assert.deepEqual(calls[1].argv, [
    bin.install,
    '-d',
    '-m',
    '755',
    '-o',
    'root',
    '-g',
    'root',
    join(ctx.profileRoot, 'd2'),
  ]);
  assert.deepEqual(calls[2].argv.slice(0, 7), [
    bin.install,
    '-m',
    '644',
    '-o',
    'root',
    '-g',
    'root',
  ]);
  assert.ok(calls[2].argv[7]?.endsWith('/signed.mobileconfig'));
  assert.equal(
    calls[2].argv[8],
    join(ctx.profileRoot, 'd2', 'nxd_doh.mobileconfig'),
  );
  // :83 — the cert-date probe
  assert.deepEqual(calls[3].argv, [
    bin.openssl,
    'x509',
    '-in',
    crt,
    '-noout',
    '-enddate',
  ]);
});

void test('update-profile usage and name errors', async () => {
  const { ctx } = fixtureCtx();
  ctx.runner = profileRunner().runner;
  const { err, io, out } = makeIo();
  // :9 — missing user → usage before anything else
  assert.equal(await updateProfileCmd(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: update-profile <user> <profile>\n');
  // :10-11 'liisa' resolves to a1x_liisa, then :12 missing profile →
  // usage AFTER resolve (bash order)
  err.length = 0;
  assert.equal(await updateProfileCmd(ctx, ['liisa'], io), 1);
  assert.equal(errText(err), 'usage: update-profile <user> <profile>\n');
  // NEW validName check (plan Deviations)
  err.length = 0;
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'NOPE'], io), 1);
  assert.equal(errText(err), 'invalid name: NOPE\n');
  // :18 — row lookup misses → "user <profile> not found" (bash quirk)
  err.length = 0;
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'nope'], io), 1);
  assert.equal(errText(err), `user nope not found in ${ctx.usersLua}\n`);
  assert.equal(outText(out), '');
});

void test('update-profile missing path/dl exits silently', async () => {
  const { ctx } = fixtureCtx({
    usersLua: `return {
  { user="a1x_liisa", profile="default", dl="d9", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="kids", path="/p9", sni="s", ecs="10.200.1.2/32", acct="a1x" },
}
`,
  });
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // :19-20 — the $(grep) assignment fails under set -e before :21 can
  // print; TS reproduces the silent exit 1, not the dead diagnostic
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'default'], io), 1);
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(errText(err), '');
  assert.equal(outText(out), '');
  assert.equal(calls.length, 0);
});

void test('update-profile openssl sign failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: () => ({ code: 1 }), // smime fails; x509 never reached
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 1); // smime only — no install
  assert.equal(calls[0].argv[1], 'smime');
});

void test('update-profile install -d failure stops before file install', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :80 — install -d fails → set -e exit before :81 and the echoes
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 2); // smime + install -d
});

void test('update-profile cert probe failure still prints empty date', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: (argv) => (argv[1] === 'x509' ? { code: 1 } : {}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :83 — the $(openssl x509 …) failure is masked by echo; allowFail parity
  assert.equal(await updateProfileCmd(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    outText(out),
    'profile updated for kids\ncertificate valid until: \n',
  );
});
