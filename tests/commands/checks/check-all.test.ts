// Tests for commands/checks/check-all.ts — the report text through
// runMain; getCheck's typed data is covered in tests/core/checks/check.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { UpdateFetch } from '../../../core/system/update-check.ts';

import { main } from '../../../commands/checks/check-all.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const digHandler = (argv: string[]) => {
  const a = argv.join(' ');
  if (a.includes('doubleclick.net')) {
    return { stdout: '0.0.0.0\n' };
  }
  if (a.includes('dnssec-failed.org')) {
    return { stdout: 'status: SERVFAIL\n' };
  }
  if (a.includes('isc.org')) {
    return { stdout: 'flags: qr rd ra ad;\n' };
  }
  if (a.includes('example.com')) {
    return { stdout: '192.0.2.1\n' };
  }
  return { stdout: '' };
};

const okFetch = (): ReturnType<UpdateFetch> =>
  Promise.resolve({
    json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
    ok: true,
  });

// check-all.sh — every probe degraded by the '*' catch-all still yields the
// bash layout; the Updates row must refresh a missing snapshot (S8 change).
void test('check-all degraded run + updates refresh', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: digHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.runner = runner;
  ctx.updateFetch = okFetch;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  // services all down under the empty catch-all → DOWN list + CHECK flags
  assert.ok(text.includes('DOWN:'));
  assert.ok(/network (OK|CHECK)/.test(text));
  assert.ok(/machine (OK|CHECK)/.test(text));
  // the missing snapshot was refreshed: status file exists with a fresh TS
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  assert.match(readFileSync(statusFile, 'utf8'), /^TS=\d+/m);
  assert.ok(text.includes('Updates'));
  // file-check's diagnostics (none here) reach stderr; nothing else does
  assert.equal(errText(err), '');
});

void test('check-all updates ERR snapshot display', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.nxdUpdatesDir, { recursive: true });
  const old = Math.floor(NOW / 1000) - 3600;
  writeFileSync(
    join(ctx.nxdUpdatesDir, 'status'),
    `TS=${old}\nUPD=pihole-FTL\nERR=\n`,
  );
  // piholeVersions newer than TS= triggers the S8 refresh; matching
  // version pairs keep UPD empty while caddy's missing cur/latest → ERR
  writeFileSync(
    ctx.piholeVersions,
    'CORE_VERSION=1.0\nGITHUB_CORE_VERSION=1.0\n' +
      'WEB_VERSION=1.0\nGITHUB_WEB_VERSION=1.0\n' +
      'FTL_VERSION=1.0\nGITHUB_FTL_VERSION=1.0\n',
  );
  utimesSync(ctx.piholeVersions, new Date(NOW), new Date(NOW));
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${old - 3600}|1500000\n` }
        : { stdout: '' },
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.runner = runner;
  // caddyLatest catches the rejection → latest '' → the snapshot is
  // rewritten with ERR set; the row shows 'could not check'
  ctx.updateFetch = () => Promise.reject(new Error('net down'));
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  const text = outText(out);
  assert.ok(text.includes('Updates'));
  assert.ok(text.includes('could not check'));
});

// The Admin log row is a `systemctl is-active rsyslog` probe — 'OK' on
// active, the state text + 'admin-log' warn otherwise.
void test('check-all admin-log row follows rsyslog is-active', async () => {
  const { ctx } = fixtureCtx();
  const runnerFor = (state: string) => {
    const { runner } = makeRunner({
      '*': () => ({ stdout: '' }),
      [bin.dig]: () => ({ stdout: '' }),
      [bin.journalctl]: () => ({ stdout: '' }),
      [bin.piholeFtl]: (argv) =>
        argv.includes('sqlite3')
          ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
          : { stdout: '' },
      [bin.systemctl]: (argv) =>
        argv.includes('rsyslog') ? { stdout: `${state}\n` } : { stdout: '' },
    });
    return runner;
  };
  ctx.updateFetch = okFetch;
  ctx.runner = runnerFor('active');
  const first = makeIo();
  await runMain(main, ctx, [], first.io);
  const text = outText(first.out);
  assert.match(text, /Admin log +· OK/);
  assert.ok(!text.includes('admin-log'));
  ctx.runner = runnerFor('failed');
  const second = makeIo();
  await runMain(main, ctx, [], second.io);
  const text2 = outText(second.out);
  assert.match(text2, /Admin log +· rsyslog failed/);
  assert.match(text2.split('\n')[0], /admin-log/);
});

// decision 2026-11-17 option b: TELEPORTER=missing warns 'teleporter'
// in the header and appends ' · teleporter missing' last on the
// Backup/Manual rows (after · LATE when present).
void test('check-all teleporter-missing rows', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const nowSec = Math.floor(NOW / 1000);
  // stale enough for · LATE so the suffix order is pinned too
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 37 * 3600}\nCOUNT=1\nFREE=9G\nTELEPORTER=missing\n`,
  );
  writeFileSync(
    join(ctx.adminAuditDir, 'manual-backup.status'),
    `TS=${nowSec - 15 * 86400}\nTELEPORTER=missing\n`,
  );
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: digHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: () => ({ stdout: '' }),
    [bin.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.runner = runner;
  ctx.updateFetch = okFetch;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  const text = outText(out);
  assert.match(text.split('\n')[0], /network CHECK [^\n]*teleporter/);
  assert.match(
    text,
    /^ +Backup +· \d+h ago · 1 copy · LATE · teleporter missing$/m,
  );
  assert.match(text, /^ +Manual +· \d+d ago · LATE · teleporter missing$/m);
});
