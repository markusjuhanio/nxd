// Tests for commands/checks/check-ports.ts — dropped lines print
// verbatim; exit is always 0 on a readable journal (decision Q7), a
// journalctl failure propagates as the child's own code.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/check-ports.ts';
import { formatLocalDateTime } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('check-ports prints dropped lines, exit 0', async () => {
  const checkReset = String(Math.floor(NOW / 1000) - 3600);
  const { ctx } = fixtureCtx({ checkReset });
  // real UFW lines carry fields after DPT (LEN=, TOS=, …) — the port
  // patterns require a trailing space, so DPT at EOL would not match
  const journal = [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=192.168.1.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=10.0.0.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=443 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=443 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=ICMP SPT=1 DPT=8 LEN=84',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60',
    'kernel: [UFW ALLOW] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
  ].join('\n');
  const { calls, runner } = makeRunner({
    [programPaths.journalctl]: () => ({ stdout: `${journal}\n` }),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  // only the first line and the DPT=4430 line survive every filter
  // (the port patterns need a trailing space: '4430' does not match)
  assert.equal(
    stdoutText(out),
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60\n' +
      'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60\n',
  );
  // journalctl got the kernel match + the reset-derived --since
  const jargv = calls[0]?.argv ?? [];
  assert.deepEqual(jargv.slice(0, 2), [
    programPaths.journalctl,
    '_TRANSPORT=kernel',
  ]);
  assert.equal(jargv[2], '--since');
  assert.equal(
    jargv[3],
    formatLocalDateTime((Math.floor(NOW / 1000) - 3600) * 1000),
  );
});

void test('check-ports empty → exit 0 (Q7)', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), '');
});

void test('check-ports journalctl failure → the child code + stderr', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.journalctl]: () => ({ code: 3, stderr: 'no journal\n' }),
  });
  ctx.dependencies.runner = runner;
  const { err, io } = makeIo();
  // ExecError propagates through runMain: exit = journalctl's own code
  assert.equal(await runMain(main, ctx, [], io), 3);
  assert.match(stderrText(err), /journalctl/);
});
