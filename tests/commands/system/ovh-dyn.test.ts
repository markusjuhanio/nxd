// Tests for commands/system/ovh-dyn.ts — the exact stdout/stderr/exit
// through runMain; the fetch/journal assertions live in
// tests/core/system/dyndns.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DynamicDnsFetch } from '../../../core/system/dyndns.ts';

import { main } from '../../../commands/system/ovh-dyn.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// fixture — one DynHost login covers both hostnames
const OVH_ENV = 'DYNHOST_LOGIN=testlogin\nDYNHOST_PASSWORD=testpass\n';

// fake DynamicDnsFetch answering `body` as the response text (see the core test)
const ovhFetch = (result: string): DynamicDnsFetch => {
  return () => Promise.resolve({ text: () => Promise.resolve(result) });
};

void test('ovh-dyn tty prints the ok line, exit 0', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  ctx.dependencies.dynamicDnsFetch = ovhFetch('good 192.0.2.1\n');
  const { runner } = makeRunner({ [programPaths.logger]: () => ({}) });
  ctx.dependencies.runner = runner;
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
  ctx.dependencies.dynamicDnsFetch = ovhFetch('nochg 192.0.2.1\n');
  const { runner } = makeRunner({});
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo(); // tty=false — like cron
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), '');
});

void test('ovh-dyn failure prints to stderr, exit 1', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  ctx.dependencies.dynamicDnsFetch = ovhFetch('badauth\n');
  const { runner } = makeRunner({
    [programPaths.getent]: () => ({ stdout: '' }),
    [programPaths.ip]: () => ({ stdout: 'default via 192.0.2.1 dev eth0\n' }),
    [programPaths.logger]: () => ({}),
    [programPaths.ping]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'ovh dynhost failed: dns.nxd.fi badauth · nxd.fi badauth\n',
  );
  assert.equal(stdoutText(out), '');
});
