// Tests for core/checks/details.ts — getDetails' typed data: the caddy
// log window, count lists, and the report shape (the report layout
// lives in tests/commands/checks/check-details.test.ts).

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getDetails } from '../../../core/checks/details.ts';
import {
  FIXTURE_NOW,
  fixtureCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;
const NOW_SEC = Math.floor(NOW / 1000);

void test('getDetails log window → typed rows', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  // every access-log line is web traffic now — DoH left Caddy's log at
  // roadmap 4f, so there is no DoH/other split any more
  writeFileSync(
    join(ctx.caddyLogDir, 'access.log'),
    `{"ts":${NOW_SEC - 100},"status":200,"duration":0.01,"request":{"remote_ip":"203.0.113.9","uri":"/dns-abc123?dns=x"}}\n` +
      `{"ts":${NOW_SEC - 90},"status":200,"duration":0.02,"request":{"remote_ip":"203.0.113.9","uri":"/dns-abc123?dns=y"}}\n` +
      `{"ts":${NOW_SEC - 80},"status":500,"duration":0.03,"request":{"remote_ip":"198.51.100.7","uri":"/dns-abc123?dns=z"}}\n` +
      `{"ts":${NOW_SEC - 70},"status":404,"duration":0.01,"request":{"remote_ip":"192.0.2.44","uri":"/wp-login.php"}}\n` +
      `{"ts":${NOW_SEC - 60},"status":200,"duration":0.01,"request":{"remote_ip":"127.0.0.1","uri":"/dns-abc123?dns=local"}}\n`,
  );
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({
      stdout:
        'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=853 LEN=60\n',
    }),
  });
  ctx.dependencies.runner = runner;
  const d = await getDetails(ctx);
  // the whole window is `other`: 5 reqs, highest count first with
  // reverse whole-line order for ties (statuses 500 before 404, the
  // /wp-login.php path sorts ahead of /dns-*)
  assert.equal(d.other.requests, 5);
  assert.equal(d.other.ipCount, 4);
  assert.deepEqual(d.other.statuses, [
    { count: 3, value: '200' },
    { count: 1, value: '500' },
    { count: 1, value: '404' },
  ]);
  // clients count-desc, tag '-' under the empty dig answer
  assert.deepEqual(d.other.ips, [
    { count: 2, tag: '-', value: '203.0.113.9' },
    { count: 1, tag: '-', value: '198.51.100.7' },
    { count: 1, tag: '-', value: '192.0.2.44' },
  ]);
  assert.deepEqual(d.other.paths, [
    { count: 1, value: '/wp-login.php' },
    { count: 1, value: '/dns-abc123?dns=z' },
    { count: 1, value: '/dns-abc123?dns=y' },
  ]);
  assert.equal(d.dot.blocked, 1);
  assert.equal(d.dot.connections, 0);
  // no baseline → no-baseline; shape fields present
  assert.equal(d.files.kind, 'no-baseline');
  assert.equal(d.nowMilliseconds, NOW);
  assert.equal(d.sinceSeconds, NOW_SEC - 86400);
  // empty meminfo path on the dev box → zeros/nulls, no crash
  assert.equal(typeof d.mem.totalMegabytes, 'number');
});
