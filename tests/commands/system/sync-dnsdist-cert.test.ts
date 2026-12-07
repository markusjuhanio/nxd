// Tests for commands/system/sync-dnsdist-cert.ts — the success line and
// the ExecError exit-code mapping through runMain; the spawn sequence
// lives in tests/core/dnsdist/dnsdist.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/sync-dnsdist-cert.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('sync-dnsdist-cert prints the synced line, exit 0', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.chown]: () => ({}),
    [programPaths.install]: () => ({}),
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    'dnsdist certificate synced and dnsdist restarted\n',
  );
  assert.equal(stderrText(err), '');
});

void test('sync-dnsdist-cert child failure exits with the child code', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    // chown fails → ExecError → runMain prints
    // its line and exits the child's code (3)
    [programPaths.chown]: () => ({ code: 3 }),
    [programPaths.install]: () => ({}),
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 3);
  assert.equal(
    stderrText(err),
    `${programPaths.chown} root:_dnsdist ${ctx.dnsdistTlsDir} exited with code 3\n`,
  );
  assert.equal(stdoutText(out), '');
});
