// Tests for core/dnsdist/dnsdist.ts — syncDnsdistCertificate returns
// void and propagates ExecError; the success line and the child's exit
// code are pinned in tests/commands/system/sync-dnsdist-cert.test.ts.

import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { syncDnsdistCertificate } from '../../../core/dnsdist/dnsdist.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import {
  fixtureCtx,
  makeCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

// the verify step's openssl calls succeed and both pubkey dumps match
const okOpenssl = (argv: string[]) =>
  argv.includes('-pubkey') || argv.includes('-pubout')
    ? { stdout: 'PUBKEY\n' }
    : {};

void test('sync-dnsdist-cert copies cert and restarts dnsdist', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: okOpenssl,
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  // pair verified first, then dir 750 root:_dnsdist, two installs
  // 640 root:_dnsdist, restart
  await syncDnsdistCertificate(ctx);
  assert.equal(statSync(ctx.dnsdistTlsDir).mode & 0o777, 0o750);
  const src = join(
    ctx.caddyAcmeDir,
    'wildcard_.example.com',
    'wildcard_.example.com',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [programPaths.openssl, 'x509', '-in', `${src}.crt`, '-noout'],
      [programPaths.openssl, 'pkey', '-in', `${src}.key`, '-noout'],
      [programPaths.openssl, 'x509', '-in', `${src}.crt`, '-pubkey', '-noout'],
      [programPaths.openssl, 'pkey', '-in', `${src}.key`, '-pubout'],
      [programPaths.chown, 'root:_dnsdist', ctx.dnsdistTlsDir],
      [
        programPaths.install,
        '-m',
        '640',
        '-o',
        'root',
        '-g',
        '_dnsdist',
        `${src}.crt`,
        join(ctx.dnsdistTlsDir, 'wildcard.crt'),
      ],
      [
        programPaths.install,
        '-m',
        '640',
        '-o',
        'root',
        '-g',
        '_dnsdist',
        `${src}.key`,
        join(ctx.dnsdistTlsDir, 'wildcard.key'),
      ],
      [programPaths.systemctl, 'restart', 'dnsdist'],
    ],
  );
});

void test('sync-dnsdist-cert install .key failure stops before restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    // set -e: the .key install fails after .crt
    // already landed; dnsdist must NOT restart
    [programPaths.install]: (argv) =>
      argv.at(-1) === join(ctx.dnsdistTlsDir, 'wildcard.key')
        ? { code: 1 }
        : {},
    [programPaths.openssl]: okOpenssl,
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(syncDnsdistCertificate(ctx), ExecError);
  assert.equal(calls.length, 7); // 4 openssl + chown + install crt + install key
  assert.ok(calls.every((c) => c.argv[0] !== programPaths.systemctl));
});

void test('sync-dnsdist-cert chown failure stops everything', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    // chown fails → no install, no restart
    [programPaths.chown]: () => ({ code: 1 }),
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: okOpenssl,
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(syncDnsdistCertificate(ctx), ExecError);
  assert.deepEqual(calls.map((c) => c.argv).slice(4), [
    [programPaths.chown, 'root:_dnsdist', ctx.dnsdistTlsDir],
  ]);
});

void test('sync-dnsdist-cert restart failure propagates ExecError', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: okOpenssl,
    // set -e: restart is the last fallible step
    [programPaths.systemctl]: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(syncDnsdistCertificate(ctx), ExecError);
  assert.equal(calls.length, 8); // 4 openssl + chown + 2 installs + restart
});

void test('sync-dnsdist-cert missing config.env → wildcard_. paths', async () => {
  const { ctx } = makeCtx(); // no configEnv preset → file absent
  const { calls, runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    [programPaths.install]: () => ({}),
    [programPaths.openssl]: okOpenssl,
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  // bash's failed `.` leaves DOMAIN unset →
  // the literal `wildcard_.` prefix keeps its trailing dot
  await syncDnsdistCertificate(ctx);
  const src = join(ctx.caddyAcmeDir, 'wildcard_.', 'wildcard_.');
  assert.equal(calls[5]?.argv[7], `${src}.crt`);
  assert.equal(calls[6]?.argv[7], `${src}.key`);
});

void test('sync-dnsdist-cert corrupt source pair → NxdError, no install, no restart', async () => {
  for (const ext of ['crt', 'key'] as const) {
    const { ctx } = fixtureCtx();
    const src = join(
      ctx.caddyAcmeDir,
      'wildcard_.example.com',
      'wildcard_.example.com',
    );
    const { calls, runner } = makeRunner({
      [programPaths.chown]: () => ({}),
      [programPaths.install]: () => ({}),
      // the file under <ext> does not parse → its openssl probe fails
      [programPaths.openssl]: (argv) =>
        argv.includes(`${src}.${ext}`) ? { code: 1 } : okOpenssl(argv),
      [programPaths.systemctl]: () => ({}),
    });
    ctx.dependencies.runner = runner;
    await assert.rejects(syncDnsdistCertificate(ctx), NxdError);
    assert.ok(
      calls.every(
        (c) =>
          c.argv[0] !== programPaths.install &&
          c.argv[0] !== programPaths.systemctl,
      ),
    );
  }
});

void test('sync-dnsdist-cert mismatched pair → NxdError, no install, no restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    [programPaths.install]: () => ({}),
    // both files parse but the cert's pubkey is not the key's
    [programPaths.openssl]: (argv) =>
      argv.includes('-pubkey')
        ? { stdout: 'CRTPUB\n' }
        : argv.includes('-pubout')
          ? { stdout: 'KEYPUB\n' }
          : {},
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(syncDnsdistCertificate(ctx), NxdError);
  assert.ok(
    calls.every(
      (c) =>
        c.argv[0] !== programPaths.install &&
        c.argv[0] !== programPaths.systemctl,
    ),
  );
});
