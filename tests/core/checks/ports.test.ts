// Tests for core/checks/ports.ts — the check-ports.sh pipeline contract:
// stdout of the last grep + its exit code.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { droppedPorts } from '../../../core/checks/ports.ts';
import { localYmdHms } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { grepHandler, makeCtx, makeRunner } from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('droppedPorts returns last-grep stdout and code', async () => {
  const checkReset = String(Math.floor(NOW / 1000) - 3600);
  const { ctx } = makeCtx({ checkReset }, NOW);
  const journal = [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=192.168.1.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=ICMP SPT=1 DPT=8 LEN=84',
  ].join('\n');
  const { calls, runner } = makeRunner({
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: `${journal}\n` }),
  });
  ctx.runner = runner;
  const res = await droppedPorts(ctx);
  assert.equal(res.code, 0);
  assert.equal(
    res.stdout,
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60\n',
  );
  // --since comes from the reset file like check-ports.sh
  const jargv = calls[0]?.argv ?? [];
  assert.equal(jargv[2], '--since');
  assert.equal(jargv[3], localYmdHms((Math.floor(NOW / 1000) - 3600) * 1000));
});

void test('droppedPorts empty journal → code 1 like the last grep', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const res = await droppedPorts(ctx);
  assert.equal(res.code, 1);
  assert.equal(res.stdout, '');
});
