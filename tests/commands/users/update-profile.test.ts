// Tests for commands/users/update-profile.ts — exact stdout/stderr/exit
// code via runMain. updateProfile is typed now (returns the certificate end date);
// child failures propagate through runMain as the ExecError argv line +
// the child's exit code.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/update-profile.ts';
import { readCertificateEndDate } from '../../../core/dnsdist/certs.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  makeRunner,
  profileRunner,
  programPaths,
  seedAcmeCert,
  stderrText,
  stdoutText,
  X509_DATE,
} from '../../helpers.ts';

const argValue = (argv: string[], name: string): string | undefined =>
  argv[argv.indexOf(name) + 1];

void test('update-profile kids happy path', async () => {
  const { ctx } = fixtureCtx();
  seedAcmeCert(ctx); // readCertificateEndDate reads a real PEM now
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  // arg order, row+fields, uuids
  // kids failover, sign+install, echoes
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  assert.equal(
    stdoutText(out),
    `profile updated for kids\ncertificate valid until: ${X509_DATE}\n`,
  );
  assert.equal(stderrText(err), '');
  // two uuid lines persisted for the next run
  const state = readFileSync(
    join(ctx.profileStateDir, 'a1x-liisa-kids.uuid'),
    'utf8',
  );
  assert.equal(state.split('\n').length, 3);
  assert.equal(calls.length, 3); // smime + install -d + install file
  const cert = join(ctx.caddyAcmeDir, 'example.com');
  const crt = join(cert, 'example.com.crt');
  const smime = calls[0].argv;
  assert.deepEqual(smime.slice(0, 6), [
    programPaths.openssl,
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
  // install -d 755 then install -m 644 root:root
  assert.deepEqual(calls[1].argv, [
    programPaths.install,
    '-d',
    '-m',
    '755',
    '-o',
    'root',
    '-g',
    'root',
    join(ctx.profileRoot, 'p-bbbbbbbbbbbbbbbb'),
  ]);
  assert.deepEqual(calls[2].argv.slice(0, 7), [
    programPaths.install,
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
    join(ctx.profileRoot, 'p-bbbbbbbbbbbbbbbb', 'nxd_doh.mobileconfig'),
  );
  // the cert date comes from readCertificateEndDate(crt) in-process: the
  // seeded PEM's validTo printed like `openssl x509 -enddate` did
  assert.equal(readCertificateEndDate(crt), X509_DATE);
});

void test('update-profile usage and name errors', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.runner = profileRunner().runner;
  const { err, io, out } = makeIo();
  // missing user → usage before anything else
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: update-profile <account> <user> <profile>\n',
  );
  // 'liisa' resolves to a1x_liisa, then missing profile →
  // usage AFTER resolve (bash order)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(
    stderrText(err),
    'usage: update-profile <account> <user> <profile>\n',
  );
  // isValidName check (added vs bash, kept)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'NOPE'], io), 1);
  assert.equal(stderrText(err), 'invalid name: NOPE\n');
  // row lookup misses → 'profile not found' (the bash quirk's
  // 'user <profile> not found in <file>' text is gone with the file)
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'nope'], io), 1);
  assert.equal(stderrText(err), 'profile not found: a1x/liisa/nope\n');
  assert.equal(stdoutText(out), '');
});

void test('update-profile missing sni/dl reports the resurrected diagnostic', async () => {
  // canonical rows can't omit fields (b3-1: the store is the source) —
  // empty sni/dl values produce the same '' the field grep missed
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'd9',
          profile: 'default',
          sni: '',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
        {
          acct: 'a1x',
          dl: '',
          profile: 'kids',
          sni: 's',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  // the $(grep) assignment failed silently in bash; the typed
  // core reports 'sni or dl missing' instead (resurrected text)
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], io), 1);
  assert.equal(stderrText(err), 'sni or dl missing for a1x/liisa/default\n');
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 0);
  // the dl half of the same gate
  err.length = 0;
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 1);
  assert.equal(stderrText(err), 'sni or dl missing for a1x/liisa/kids\n');
  assert.equal(calls.length, 0);
});

// a corrupt dl (non-empty but not the generated p-<16hex> shape)
// fails loudly — it steers join(ctx.profileRoot, dl)
void test('update-profile bad dl → invalid', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: '../../etc',
          profile: 'default',
          sni: 'aaaaaaaaaaaaaaaa.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], io), 1);
  assert.equal(stderrText(err), 'bad dl for a1x/liisa/default\n');
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 0);
});

// a corrupt sni (non-empty but not the generated <16hex>.<domain>
// shape) fails loudly — it lands unescaped in the signed XML
void test('update-profile bad sni → invalid', async () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'p-aaaaaaaaaaaaaaaa',
          profile: 'default',
          sni: 'bad.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  const { calls, runner } = profileRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'default'], io), 1);
  assert.equal(stderrText(err), 'bad sni for a1x/liisa/default\n');
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 0);
});

void test('update-profile openssl sign failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: () => ({ code: 1 }), // smime fails; x509 never reached
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 1);
  assert.equal(stdoutText(out), '');
  // the ExecError propagates through runMain: argv line + child code
  assert.match(stderrText(err), /openssl/);
  assert.equal(calls.length, 1); // smime only — no install
  assert.equal(calls[0].argv[1], 'smime');
});

void test('update-profile install -d failure stops before file install', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [programPaths.openssl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  // install -d fails → set -e exit before the file install and the echoes
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 1);
  assert.equal(stdoutText(out), '');
  assert.equal(calls.length, 2); // smime + install -d
});

void test('update-profile missing cert file prints empty date', async () => {
  const { ctx } = fixtureCtx(); // no seedAcmeCert → the crt read fails
  const { runner } = makeRunner({
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  // the $(openssl x509 …) failure was masked by echo; readCertificateEndDate
  // returns '' the same way for an unreadable file
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  assert.equal(
    stdoutText(out),
    'profile updated for kids\ncertificate valid until: \n',
  );
});
