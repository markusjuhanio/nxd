// Tests for core/checks/details.ts — getDetails' typed data: the caddy
// log window split, count lists, lvl math (the report layout lives in
// tests/commands/checks/check-details.test.ts).

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getDetails } from '../../../core/checks/details.ts';
import { bin, FIXTURE_NOW, fixtureCtx, makeRunner } from '../../helpers.ts';

const NOW = FIXTURE_NOW;
const NOW_SEC = Math.floor(NOW / 1000);

void test('getDetails log window → typed rows', async () => {
  const { ctx } = fixtureCtx({
    usersLua:
      'return {\n  { user="a1x_liisa", profile="default", dl="d1", path="/dns-abc123", sni="s1.example.com", ecs="10.200.1.1/32", acct="a1x" },\n}\n',
  });
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  // 3 DoH hits (two 200, one 500 — 66% → BAD) + one non-DoH request;
  // the last DoH line's ts feeds lastTs
  writeFileSync(
    join(ctx.caddyLogDir, 'access.log'),
    `{"ts":${NOW_SEC - 100},"remote_ip":"203.0.113.9","status":200,"uri":"/dns-abc123?dns=x","duration":0.01}\n` +
      `{"ts":${NOW_SEC - 90},"remote_ip":"203.0.113.9","status":200,"uri":"/dns-abc123?dns=y","duration":0.02}\n` +
      `{"ts":${NOW_SEC - 80},"remote_ip":"198.51.100.7","status":500,"uri":"/dns-abc123?dns=z","duration":0.03}\n` +
      `{"ts":${NOW_SEC - 70},"remote_ip":"192.0.2.44","status":404,"uri":"/wp-login.php","duration":0.01}\n` +
      `{"ts":${NOW_SEC - 60},"remote_ip":"127.0.0.1","status":200,"uri":"/dns-abc123?dns=local","duration":0.01}\n`,
  );
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({
      stdout:
        'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60\n',
    }),
  });
  ctx.runner = runner;
  const d = await getDetails(ctx);
  // DoH window: 3 reqs (the 127.0.0.1 line is local → other), 2/3 200 → BAD
  assert.equal(d.doh.total, 3);
  assert.equal(d.lvl, 'BAD');
  assert.deepEqual(d.doh.status, [
    { n: 2, v: '200' },
    { n: 1, v: '500' },
  ]);
  assert.equal(d.doh.lastTs, NOW_SEC - 80);
  assert.deepEqual(d.doh.durations, [0.01, 0.02, 0.03]);
  // clients count-desc, tag '-' under the empty dig answer
  assert.deepEqual(d.doh.clients, [
    { n: 2, tag: '-', v: '203.0.113.9' },
    { n: 1, tag: '-', v: '198.51.100.7' },
  ]);
  // other = non-DoH uris only (the local DoH hit is excluded from both)
  assert.equal(d.other.reqs, 1);
  assert.equal(d.dot.blocked, 1);
  assert.equal(d.dot.conns, 0);
  // no baseline → no-baseline; shape fields present
  assert.equal(d.files.kind, 'no-baseline');
  assert.equal(d.nowMs, NOW);
  assert.equal(d.sinceSec, NOW_SEC - 86400);
  // empty meminfo path on the dev box → zeros/nulls, no crash
  assert.equal(typeof d.mem.totalMb, 'number');
});
