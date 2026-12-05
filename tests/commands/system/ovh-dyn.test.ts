// Tests for commands/system/ovh-dyn.ts — the exact stdout/stderr/exit
// through runMain; the fetch/journal assertions live in
// tests/core/system/dyndns.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DynFetch } from '../../../core/system/dyndns.ts';

import { main } from '../../../commands/system/ovh-dyn.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  makeCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// fixture — one DynHost login covers both hostnames
const OVH_ENV = 'DYNHOST_LOGIN=testlogin\nDYNHOST_PASSWORD=testpass\n';

// fake DynFetch answering `body` as the response text (see the core test)
const ovhFetch = (result: string): DynFetch => {
  return () => Promise.resolve({ text: () => Promise.resolve(result) });
};

void test('ovh-dyn tty prints the ok line, exit 0', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  ctx.deps.dynFetch = ovhFetch('good 192.0.2.1\n');
  const { runner } = makeRunner({ [bin.logger]: () => ({}) });
  ctx.deps.runner = runner;
  const { err, io, out } = makeIo(true);
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    'ovh dynhost ok: dns.nxd.fi good 192.0.2.1 · nxd.fi good 192.0.2.1\n',
  );
  assert.equal(stderrText(err), '');
});

void test('ovh-dyn non-tty stays silent, exit 0', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  ctx.deps.dynFetch = ovhFetch('nochg 192.0.2.1\n');
  const { runner } = makeRunner({});
  ctx.deps.runner = runner;
  const { err, io, out } = makeIo(); // tty=false — like cron
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
});

void test('ovh-dyn failure prints to stderr, exit 1', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  ctx.deps.dynFetch = ovhFetch('badauth\n');
  const { runner } = makeRunner({
    [bin.getent]: () => ({ stdout: '' }),
    [bin.ip]: () => ({ stdout: 'default via 192.0.2.1 dev eth0\n' }),
    [bin.logger]: () => ({}),
    [bin.ping]: () => ({}),
  });
  ctx.deps.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'ovh dynhost failed: dns.nxd.fi badauth · nxd.fi badauth\n',
  );
  assert.equal(stdoutText(out), '');
});
