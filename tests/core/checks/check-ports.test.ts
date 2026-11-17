// Tests for core/checks/check-ports.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13c).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkPorts } from '../../../core/checks/check-ports.ts';
import { localYmdHms } from '../../../core/pure/format.ts';
import {
  bin,
  FIXTURE_NOW,
  fixtureCtx,
  grepHandler,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

// ---------- check-ports.sh ----------

void test('check-ports', async () => {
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
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: `${journal}\n` }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await checkPorts(ctx, [], io), 0);
  // only the first line and the DPT=4430 line survive every filter
  // (the port patterns need a trailing space: '4430' does not match)
  assert.equal(
    outText(out),
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60\n' +
      'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60\n',
  );
  // journalctl got the kernel match + the reset-derived --since
  const jargv = calls[0]?.argv ?? [];
  assert.deepEqual(jargv.slice(0, 2), [bin.journalctl, '_TRANSPORT=kernel']);
  assert.equal(jargv[2], '--since');
  assert.equal(jargv[3], localYmdHms((Math.floor(NOW / 1000) - 3600) * 1000));
});

void test('check-ports empty → exit 1', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // the pipeline's exit is the last grep's: no output → 1
  assert.equal(await checkPorts(ctx, [], io), 1);
  assert.equal(outText(out), '');
});
