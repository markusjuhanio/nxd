// Tests for core/checks/ports.ts — the UFW/kernel-journal line filters
// and listDroppedFirewallLines' contract: filtered lines in, ExecError out.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  filterAcceptedDotLines,
  filterBlockedDotLines,
  filterDroppedFirewallLines,
  listDroppedFirewallLines,
} from '../../../core/checks/ports.ts';
import { formatLocalDateTime } from '../../../core/pure/format.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('filterDroppedFirewallLines — the check-ports grep chain verbatim', () => {
  const journal = [
    // survives: UFW BLOCK, public SRC, no port/ICMP exclusion
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    // private-source exclusions
    'kernel: [UFW BLOCK] IN=eth0 SRC=192.168.1.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=10.0.0.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=127.0.0.1 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=fe80::1 DST=ff02::1 PROTO=UDP SPT=1 DPT=22 LEN=60',
    // SPT exclusion — the patterns need the trailing space
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=443 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=853 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=80 DPT=22 LEN=60',
    // DPT exclusion — '4430' does NOT match 'DPT=443 ' (space anchor)
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=443 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=853 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=UDP SPT=1 DPT=51820 LEN=60',
    // PROTO=ICMP substring
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=ICMP SPT=1 DPT=8 LEN=84',
    // not a BLOCK line at all
    'kernel: [UFW ALLOW] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
  ];
  assert.deepEqual(filterDroppedFirewallLines(journal), [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60',
  ]);
});

void test('filterAcceptedDotLines — DPT=853 substring quirk kept', () => {
  const lines = [
    'kernel: [UFW ALLOW] IN=eth0 SRC=9.9.9.9 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60',
    // DPT=8530 matches the substring rule (bash grep had no word anchor)
    'kernel: [UFW ALLOW] IN=eth0 SRC=9.9.9.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=8530 LEN=60',
    // loopback excluded by 'SRC=127.0.0.1 ' (with space)
    'kernel: [UFW ALLOW] IN=eth0 SRC=127.0.0.1 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60',
    // BLOCK does not count
    'kernel: [UFW BLOCK] IN=eth0 SRC=9.9.9.9 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60',
  ];
  assert.deepEqual(filterAcceptedDotLines(lines), [
    'kernel: [UFW ALLOW] IN=eth0 SRC=9.9.9.9 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60',
    'kernel: [UFW ALLOW] IN=eth0 SRC=9.9.9.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=8530 LEN=60',
  ]);
  assert.deepEqual(filterBlockedDotLines(lines), [
    'kernel: [UFW BLOCK] IN=eth0 SRC=9.9.9.9 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60',
  ]);
});

void test('listDroppedFirewallLines returns filtered lines; --since from reset', async () => {
  const checkReset = String(Math.floor(NOW / 1000) - 3600);
  const { ctx } = makeCtx({ checkReset }, NOW);
  const journal = [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=192.168.1.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
  ].join('\n');
  const { calls, runner } = makeRunner({
    [programPaths.journalctl]: () => ({ stdout: `${journal}\n` }),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await listDroppedFirewallLines(ctx), [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
  ]);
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

void test('listDroppedFirewallLines empty journal → empty list', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.journalctl]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await listDroppedFirewallLines(ctx), []);
});

void test('listDroppedFirewallLines journalctl failure → ExecError propagates', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.journalctl]: () => ({ code: 3, stderr: 'no journal\n' }),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(listDroppedFirewallLines(ctx), ExecError);
});
