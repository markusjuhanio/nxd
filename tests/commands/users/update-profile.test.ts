// Tests for commands/users/update-profile.ts — exact stdout/stderr/exit
// code via runMain. updateProfile is typed now (returns the enddate);
// child failures propagate through runMain as the ExecError argv line +
// the child's exit code.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/update-profile.ts';
import { certEnddate } from '../../../core/checks/probes.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  fixtureCtx,
  makeIo,
  makeRunner,
  profileRunner,
  seedAcmeCert,
  stderrText,
  stdoutText,
  X509_DATE,
} from '../../helpers.ts';

const argValue = (argv: string[], name: string): string | undefined =>
  argv[argv.indexOf(name) + 1];

void test('update-profile kids happy path', async () => {
  const { ctx } = fixtureCtx();
  seedAcmeCert(ctx); // certEnddate reads a real PEM now
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-profile.sh:9-12 arg order, :17-23 row+fields, :30-36 uuids,
  // :41 kids failover, :72-81 sign+install, :82-83 echoes
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    stdoutText(out),
    `profile updated for kids\ncertificate valid until: ${X509_DATE}\n`,
  );
  assert.equal(stderrText(err), '');
  // :30-36 — two uuid lines persisted for the next run
  const state = readFileSync(
    join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'),
    'utf8',
  );
  assert.equal(state.split('\n').length, 3);
  assert.equal(calls.length, 3); // smime + install -d + install file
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
  // :83 — the cert date comes from certEnddate(crt) in-process: the
  // seeded PEM's validTo printed like `openssl x509 -enddate` did
  assert.equal(certEnddate(crt), X509_DATE);
});

void test('update-profile usage and name errors', async () => {
  const { ctx } = fixtureCtx();
  ctx.runner = profileRunner().runner;
  const { err, io, out } = makeIo();
  // :9 — missing user → usage before anything else
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: update-profile <user> <profile>\n');
  // :10-11 'liisa' resolves to a1x_liisa, then :12 missing profile →
  // usage AFTER resolve (bash order)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa'], io), 1);
  assert.equal(stderrText(err), 'usage: update-profile <user> <profile>\n');
  // validName check (added vs bash, kept)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'NOPE'], io), 1);
  assert.equal(stderrText(err), 'invalid name: NOPE\n');
  // :18 — row lookup misses → 'profile not found' (the bash quirk's
  // 'user <profile> not found in <file>' text is gone with the file)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'nope'], io), 1);
  assert.equal(stderrText(err), 'profile not found: a1x_liisa/nope\n');
  assert.equal(stdoutText(out), '');
});

void test('update-profile missing sni/dl reports the resurrected diagnostic', async () => {
  // canonical rows can't omit fields (b3-1: the store is the source) —
  // empty sni/dl values produce the same '' the field grep missed; the
  // path column is vestigial since roadmap 4f and gates nothing
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'd9',
          path: '/p9',
          profile: 'default',
          sni: '',
          statsOff: false,
          user: 'a1x_liisa',
        },
        {
          acct: 'a1x',
          dl: '',
          path: '/p9',
          profile: 'kids',
          sni: 's',
          statsOff: false,
          user: 'a1x_liisa',
        },
      ],
    },
  });
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // :19-20 — the $(grep) assignment failed silently in bash; the typed
  // core reports 'sni or dl missing' instead (resurrected :21 text)
  assert.equal(await runMain(main, ctx, ['liisa', 'default'], io), 1);
  assert.equal(stderrText(err), 'sni or dl missing for a1x_liisa/default\n');
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 0);
  // the dl half of the same gate
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  assert.equal(stderrText(err), 'sni or dl missing for a1x_liisa/kids\n');
  assert.equal(calls.length, 0);
});

void test('update-profile openssl sign failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: () => ({ code: 1 }), // smime fails; x509 never reached
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  assert.equal(stdoutText(out), '');
  // the ExecError propagates through runMain: argv line + child code
  assert.match(stderrText(err), /openssl/);
  assert.equal(calls.length, 1); // smime only — no install
  assert.equal(calls[0].argv[1], 'smime');
});

void test('update-profile install -d failure stops before file install', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :80 — install -d fails → set -e exit before :81 and the echoes
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 1);
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 2); // smime + install -d
});

void test('update-profile missing cert file prints empty date', async () => {
  const { ctx } = fixtureCtx(); // no seedAcmeCert → the crt read fails
  const { runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :83 — the $(openssl x509 …) failure was masked by echo; certEnddate
  // returns '' the same way for an unreadable file
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    stdoutText(out),
    'profile updated for kids\ncertificate valid until: \n',
  );
});
