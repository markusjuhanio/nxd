// Tests for core/checks/check.ts — getCheck's typed data on a degraded
// run (the report layout lives in tests/commands/checks/check-all.test.ts).

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getCheck } from '../../../core/checks/check.ts';
import { bin, FIXTURE_NOW, fixtureCtx, makeRunner } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('getCheck degraded run → typed data', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.runner = runner;
  ctx.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const d = await getCheck(ctx);
  // the four services all down under the empty catch-all
  assert.deepEqual(d.servicesDown, [
    'caddy',
    'dnsdist',
    'unbound',
    'pihole-FTL',
  ]);
  assert.ok(d.warn.includes('services'));
  // no cert files → 'cert' + 'dot-cert'; empty meminfo/journal paths ok
  assert.ok(d.warn.includes('cert'));
  assert.ok(d.warn.includes('dot-cert'));
  // the fixture lua counts: 3 users, 4 profile rows, 2 accounts
  assert.deepEqual(d.counts, { accounts: 2, profiles: 4, users: 3 });
  // no baseline → no-baseline result, 'files' warn
  assert.equal(d.files.kind, 'no-baseline');
  assert.ok(d.warn.includes('files'));
  // the missing update snapshot was refreshed through ctx.updateFetch
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  const text = readFileSync(statusFile, 'utf8');
  assert.match(text, /^TS=\d+/m);
  // caddy cur '' → ERR caddy; no piholeVersions → the three pihole ERRs
  assert.equal(d.updates?.err, 'caddy pihole-core pihole-web pihole-ftl');
  assert.ok(d.warn.includes('update-check'));
  // rsyslog active → no admin-log warn
  assert.ok(!d.warn.includes('admin-log'));
  // window data
  assert.equal(d.nowMs, NOW);
  assert.equal(d.sinceSec, Math.floor(NOW / 1000) - 86400);
  assert.equal(d.dropped, 0);
  assert.equal(d.dot.conns, 0);
});
