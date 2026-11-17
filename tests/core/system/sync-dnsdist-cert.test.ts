// Tests for core/system/sync-dnsdist-cert.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { syncDnsdistCert } from '../../../core/system/sync-dnsdist-cert.ts';
import {
  bin,
  fixtureCtx,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

void test('sync-dnsdist-cert copies cert and restarts dnsdist', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // sync-dnsdist-cert.sh:8-13 — dir 750 root:_dnsdist, two installs
  // 640 root:_dnsdist, restart, echo
  assert.equal(await syncDnsdistCert(ctx, [], io), 0);
  assert.equal(
    outText(out),
    'dnsdist certificate synced and dnsdist restarted\n',
  );
  assert.equal(statSync(ctx.dnsdistTlsDir).mode & 0o777, 0o750);
  const src = join(
    ctx.caddyAcmeDir,
    'wildcard_.example.com',
    'wildcard_.example.com',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.chown, 'root:_dnsdist', ctx.dnsdistTlsDir],
      [
        bin.install,
        '-o',
        'root',
        '-g',
        '_dnsdist',
        '-m',
        '640',
        `${src}.crt`,
        join(ctx.dnsdistTlsDir, 'wildcard.crt'),
      ],
      [
        bin.install,
        '-o',
        'root',
        '-g',
        '_dnsdist',
        '-m',
        '640',
        `${src}.key`,
        join(ctx.dnsdistTlsDir, 'wildcard.key'),
      ],
      [bin.systemctl, 'restart', 'dnsdist'],
    ],
  );
});

void test('sync-dnsdist-cert install .key failure stops before restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    // sync-dnsdist-cert.sh:11 — set -e: the .key install fails after .crt
    // already landed; dnsdist must NOT restart
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.dnsdistTlsDir, 'wildcard.key')
        ? { code: 1 }
        : {},
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await syncDnsdistCert(ctx, [], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 3); // chown + install crt + install key
  assert.ok(calls.every((c) => c.argv[0] !== bin.systemctl));
});

void test('sync-dnsdist-cert chown failure stops everything', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    // sync-dnsdist-cert.sh:9 — chown fails → no install, no restart
    [bin.chown]: () => ({ code: 1 }),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await syncDnsdistCert(ctx, [], io), 1);
  assert.deepEqual(
    calls.map((c) => c.argv),
    [[bin.chown, 'root:_dnsdist', ctx.dnsdistTlsDir]],
  );
});

void test('sync-dnsdist-cert restart failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    // sync-dnsdist-cert.sh:12 — set -e: restart is the last fallible step
    [bin.systemctl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await syncDnsdistCert(ctx, [], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 4); // chown + 2 installs + restart
});

void test('sync-dnsdist-cert missing config.env → wildcard_. paths', async () => {
  const { ctx } = makeCtx(); // no configEnv preset → file absent
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  // sync-dnsdist-cert.sh:2,6 — bash's failed `.` leaves DOMAIN unset →
  // the literal `wildcard_.` prefix keeps its trailing dot
  assert.equal(await syncDnsdistCert(ctx, [], io), 0);
  const src = join(ctx.caddyAcmeDir, 'wildcard_.', 'wildcard_.');
  assert.equal(calls[1]?.argv[7], `${src}.crt`);
  assert.equal(calls[2]?.argv[7], `${src}.key`);
});
