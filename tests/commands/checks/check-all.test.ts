// Tests for commands/checks/check-all.ts — the report text through
// runMain; getCheck's typed data is covered in tests/core/checks/check.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { UpdateCheckFetch } from '../../../core/system/updates.ts';

import { main } from '../../../commands/checks/check-all.ts';
import { formatLocalDate } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { scanQueueDbPath } from '../../../core/scamwatch/queue.ts';
import { scanQueueStatus } from '../../../core/scamwatch/status.ts';
import {
  insertOrUpdateScanEntryRow,
  replaceListSourceRows,
  updateListSourceStatus,
} from '../../../core/store/catalog.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  blkEntry,
  dropStore,
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  seedBundle,
  stderrText,
  stdoutText,
  TEST_CRT_PEM,
  X509_DATE,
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

const okFetch = (): ReturnType<UpdateCheckFetch> =>
  Promise.resolve({
    json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
    ok: true,
  });

// check-all — every probe degraded by the '*' catch-all still yields the
// bash layout; the Updates row must refresh a missing snapshot (S8 change).
void test('check-all degraded run + updates refresh', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = stdoutText(out);
  // services all down under the empty catch-all → DOWN list + CHECK flags
  assert.ok(text.includes('DOWN:'));
  // width 11 pinned byte-exact: 'Services' (8 chars) + 3 pad + 1 sep space
  assert.ok(text.includes('  Services    · '));
  assert.ok(/network (OK|CHECK)/.test(text));
  assert.ok(/machine (OK|CHECK)/.test(text));
  // the missing snapshot was refreshed: status file exists with a fresh TS
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  assert.match(readFileSync(statusFile, 'utf8'), /^TS=\d+/m);
  assert.ok(text.includes('Updates'));
  // file-check's diagnostics (none here) reach stderr; nothing else does
  assert.equal(stderrText(err), '');
});

void test('check-all updates ERR snapshot display', async () => {
  const { ctx } = fixtureCtx();
  // no status file → the S8 refresh runs; a rejected fetch leaves caddy
  // unchecked → the snapshot is rewritten with ERR set and the row
  // shows 'could not check'
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () => Promise.reject(new Error('net down'));
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  const text = stdoutText(out);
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
      [programPaths.dig]: () => ({ stdout: '' }),
      [programPaths.journalctl]: () => ({ stdout: '' }),
      [programPaths.systemctl]: (argv) =>
        argv.includes('rsyslog') ? { stdout: `${state}\n` } : { stdout: '' },
    });
    return runner;
  };
  ctx.dependencies.updateFetch = okFetch;
  ctx.dependencies.runner = runnerFor('active');
  const first = makeIo();
  await runMain(main, ctx, [], first.io);
  const text = stdoutText(first.out);
  assert.match(text, /Admin log {3}· OK/);
  assert.ok(!text.includes('admin-log'));
  ctx.dependencies.runner = runnerFor('failed');
  const second = makeIo();
  await runMain(main, ctx, [], second.io);
  const text2 = stdoutText(second.out);
  assert.match(text2, /Admin log {3}· rsyslog failed/);
  assert.match(text2.split('\n')[0], /admin-log/);
});

// W20 — a failed `ss` probe renders `unknown` rows + the `listening`
// warn, never a fake `Listening · OK` or `0 active`
void test('check-all ss probe failure → unknown rows + listening warn', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  const text = stdoutText(out);
  assert.match(text, /^ {2}Listening {3}· unknown$/m);
  assert.match(text, /^ {2}DoT {9}· 0 conns · 0 IPs · unknown$/m);
  assert.match(text.split('\n')[0], /listening/);
});

// stage C1 — the `Bundle` row compares the dnsdist-reported loaded
// version (/run/dnsdist/bundle.version, ctx.dnsdistBundleVersion) with
// the disk's `current` MANIFEST; drift shows DRIFT + the `bundle` warn
void test('check-all Bundle row match, drift and none', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  // no bundle at all → 'none', no warn
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  const noneText = stdoutText(none.out);
  assert.match(noneText, /^ {2}Bundle {6}· none$/m);
  assert.ok(!noneText.split('\n')[0].includes('bundle'));
  // loaded version matches the MANIFEST → the bare `v<n>`
  mkdirSync(join(ctx.bundleDir, 'current'), { recursive: true });
  writeFileSync(join(ctx.bundleDir, 'current', 'MANIFEST'), 'version 7\n');
  writeFileSync(ctx.dnsdistBundleVersion, '7\n');
  const match = makeIo();
  await runMain(main, ctx, [], match.io);
  const matchText = stdoutText(match.out);
  assert.match(matchText, /^ {2}Bundle {6}· v7$/m);
  assert.ok(!matchText.split('\n')[0].includes('bundle'));
  // dnsdist behind (or ahead of) the disk → DRIFT row + `bundle` warn
  writeFileSync(ctx.dnsdistBundleVersion, '6\n');
  const drift = makeIo();
  await runMain(main, ctx, [], drift.io);
  const driftText = stdoutText(drift.out);
  assert.match(driftText, /^ {2}Bundle {6}· v7 · loaded 6 DRIFT$/m);
  assert.match(driftText.split('\n')[0], /network CHECK [^\n]*bundle/);
});

// roadmap 2b C2-3 — the `Lists` row comes wholly from the lists table:
// `<h>h ago|unknown · fetch ok/total` plus failed/stale counters; the
// `<m>M domains` segment shows only with a live blocklist.cdb (unique
// records); an empty table shows unknown age and 0/0
void test('check-all Lists row from the lists table', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const { io, out } = makeIo();
  await runMain(main, ctx, [], io);
  const text = stdoutText(out);
  assert.match(text, /^ {2}Lists {7}· unknown · fetch 0\/0$/m);
  // two fresh ok rows → age + fetch 2/2, no counters; no bundle yet,
  // so no `M domains` segment
  const db = openStore(ctx.dataDb);
  const nowSec = Math.floor(NOW / 1000);
  try {
    replaceListSourceRows(db, [
      { category: 'ads', url: 'https://a.example/x' },
      { category: 'ads', url: 'https://b.example/y' },
    ]);
    for (const u of ['https://a.example/x', 'https://b.example/y']) {
      updateListSourceStatus(db, u, {
        lastError: '',
        lastOk: String(nowSec - 5 * 3600),
        nameCount: 10,
      });
    }
  } finally {
    db.close();
  }
  const second = makeIo();
  await runMain(main, ctx, [], second.io);
  assert.match(stdoutText(second.out), /^ {2}Lists {7}· 5h ago · fetch 2\/2$/m);
  // a live blocklist.cdb → its unique record count joins the row
  seedBundle(ctx, {
    blocklist: [
      blkEntry('ads.example.com', 1),
      blkEntry('track.example.net', 1),
    ],
  });
  const seeded = makeIo();
  await runMain(main, ctx, [], seeded.io);
  assert.match(
    stdoutText(seeded.out),
    /^ {2}Lists {7}· 5h ago · 0\.0M domains · fetch 2\/2$/m,
  );
  // one failed + one stale → the counters append
  const db2 = openStore(ctx.dataDb);
  try {
    updateListSourceStatus(db2, 'https://a.example/x', {
      lastError: 'http 503',
      lastOk: String(nowSec - 5 * 3600),
      nameCount: 10,
    });
    updateListSourceStatus(db2, 'https://b.example/y', {
      lastError: '',
      lastOk: String(nowSec - 20 * 3600),
      nameCount: 10,
    });
  } finally {
    db2.close();
  }
  const third = makeIo();
  await runMain(main, ctx, [], third.io);
  assert.match(
    stdoutText(third.out),
    /^ {2}Lists {7}· 20h ago · 0\.0M domains · fetch 0\/2 · 1 failed · 1 stale$/m,
  );
});

// roadmap 4c — the Resolver row reads ctx.dnsdistUpstream (the file
// dnsdist's maintenance() writes): unbound / FALLBACK dns4eu / DOWN /
// unknown, plus the fallback warns on the header line
void test('check-all Resolver row + fallback warns', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  // header tokens: warn names are space-separated words, so a plain
  // split keeps 'fallback' and 'fallback-down' distinct
  const headTokens = (text: string): string[] =>
    (text.split('\n')[0] ?? '').split(/\s+/);
  // no upstream file → 'unknown', no fallback warns
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  const noneText = stdoutText(none.out);
  assert.match(noneText, /^ {2}Resolver {4}· unknown$/m);
  assert.ok(!headTokens(noneText).includes('fallback'));
  assert.ok(!headTokens(noneText).includes('fallback-down'));
  // both up → 'unbound'
  writeFileSync(ctx.dnsdistUpstream, 'unbound=up\ndns4eu=up\n');
  const up = makeIo();
  await runMain(main, ctx, [], up.io);
  const upText = stdoutText(up.out);
  assert.match(upText, /^ {2}Resolver {4}· unbound$/m);
  assert.ok(!headTokens(upText).includes('fallback'));
  assert.ok(!headTokens(upText).includes('fallback-down'));
  // unbound down → FALLBACK dns4eu + `fallback` on the header
  writeFileSync(ctx.dnsdistUpstream, 'unbound=down\ndns4eu=up\n');
  const fb = makeIo();
  await runMain(main, ctx, [], fb.io);
  const fbText = stdoutText(fb.out);
  assert.match(fbText, /^ {2}Resolver {4}· FALLBACK dns4eu$/m);
  assert.ok(headTokens(fbText).includes('fallback'));
  assert.ok(!headTokens(fbText).includes('fallback-down'));
  // dns4eu down while unbound serves → 'unbound · fallback down' warn
  writeFileSync(ctx.dnsdistUpstream, 'unbound=up\ndns4eu=down\n');
  const fbd = makeIo();
  await runMain(main, ctx, [], fbd.io);
  const fbdText = stdoutText(fbd.out);
  assert.match(fbdText, /^ {2}Resolver {4}· unbound · fallback down$/m);
  assert.ok(headTokens(fbdText).includes('fallback-down'));
  assert.ok(!headTokens(fbdText).includes('fallback'));
  // both down → DOWN + both warns
  writeFileSync(ctx.dnsdistUpstream, 'unbound=down\ndns4eu=down\n');
  const both = makeIo();
  await runMain(main, ctx, [], both.io);
  const bothText = stdoutText(both.out);
  assert.match(bothText, /^ {2}Resolver {4}· DOWN$/m);
  assert.ok(headTokens(bothText).includes('fallback'));
  assert.ok(headTokens(bothText).includes('fallback-down'));
});

// the DoH USAGE row reads ctx.dnsdistDoh (dnsdist's per-minute dump):
// `<n> req · last <m>min ago`, and `0 req · last never` with no file
void test('check-all DoH row from the dnsdist dump', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  // no file → never
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  assert.match(stdoutText(none.out), /^ {2}DoH {9}· 0 req · last never$/m);
  // three in-window requests, last hit 2min ago
  const nowSec = Math.floor(NOW / 1000);
  const floor = Math.floor((nowSec - 86400) / 60) * 60;
  writeFileSync(
    ctx.dnsdistDoh,
    `last=${nowSec - 120}\n${floor - 60}=9\n${floor}=1\n${floor + 3600}=2\n`,
  );
  const hit = makeIo();
  await runMain(main, ctx, [], hit.io);
  assert.match(stdoutText(hit.out), /^ {2}DoH {9}· 3 req · last 2min ago$/m);
});

// roadmap 4d D1 — the Jobs row ends UPKEEP: OK, or `<state> <name>`
// per non-ok job in the table order; non-ok jobs also push the `jobs`
// header warn
void test('check-all Jobs row + jobs warn', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const headTokens = (text: string): string[] =>
    (text.split('\n')[0] ?? '').split(/\s+/);
  // no files → the five 'never' entries (bundle is 'ok': both null)
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  const noneText = stdoutText(none.out);
  assert.match(
    noneText,
    /^ {2}Jobs {8}· never public-stats · never scan-worker · never scan-discover · never safesearch-update · never lists-update · never trim-stats$/m,
  );
  assert.ok(headTokens(noneText).includes('jobs'));
  // fresh OK files → the bare OK, warn gone
  const dir = join(ctx.adminAuditDir, 'jobs');
  mkdirSync(dir, { recursive: true });
  const nowSec = Math.floor(NOW / 1000);
  for (const n of [
    'public-stats',
    'scan-worker',
    'scan-discover',
    'safesearch-update',
    'lists-update',
    'trim-stats',
  ]) {
    writeFileSync(join(dir, n), `OK=${nowSec}\nERR=\nMSG=\n`);
  }
  const ok = makeIo();
  await runMain(main, ctx, [], ok.io);
  const okText = stdoutText(ok.out);
  assert.match(okText, /^ {2}Jobs {8}· OK$/m);
  assert.ok(!headTokens(okText).includes('jobs'));
  // one failed + one missing → only the non-ok entries show
  writeFileSync(
    join(dir, 'lists-update'),
    `OK=${nowSec - 100}\nERR=${nowSec}\nMSG=exit 1\n`,
  );
  unlinkSync(join(dir, 'trim-stats'));
  const mixed = makeIo();
  await runMain(main, ctx, [], mixed.io);
  const mixedText = stdoutText(mixed.out);
  assert.match(
    mixedText,
    /^ {2}Jobs {8}· fail lists-update · never trim-stats$/m,
  );
});

// roadmap 6b — the SECURITY section's `Review` row: unknown when the
// queue DB is missing, none with no unreviewed candidates, `N to review`
// when they exist
void test('check-all Review row: unknown / none / N to review', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  // no queue DB → unknown
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  assert.match(stdoutText(none.out), /^ {2}Review {6}· unknown$/m);
  // empty queue → none
  scanQueueStatus(ctx);
  const empty = makeIo();
  await runMain(main, ctx, [], empty.io);
  assert.match(stdoutText(empty.out), /^ {2}Review {6}· none$/m);
  // two unreviewed candidates → the count row + the scan-review warn
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    for (const host of ['posti-scam.example', 'vero-scam.example']) {
      db.prepare(
        'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
          'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
          'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
          "VALUES (?, ?, 'user', 'done', 'scam', 'candidate', 1, 0, ?, 0, '', NULL, NULL, '', 'ct', 0, ?, ?)",
      ).run(host, host, NOW, NOW, NOW);
    }
  } finally {
    db.close();
  }
  const found = makeIo();
  await runMain(main, ctx, [], found.io);
  const foundText = stdoutText(found.out);
  assert.match(foundText, /^ {2}Review {6}· 2 to review · scan-queue$/m);
  assert.match(foundText.split('\n')[0], /scan-review/);
});

// roadmap 6b — the SECURITY section's `Discovery` row: unknown when the
// queue DB is missing, `-` before the first run, then per-source ages
void test('check-all Discovery row: unknown / - / per-source ages', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  assert.match(stdoutText(none.out), /^ {2}Discovery {3}· unknown$/m);
  scanQueueStatus(ctx);
  const empty = makeIo();
  await runMain(main, ctx, [], empty.io);
  assert.match(stdoutText(empty.out), /^ {2}Discovery {3}· -$/m);
  const db = new DatabaseSync(scanQueueDbPath(ctx));
  try {
    for (const [key, ageMs] of [
      ['ct', 3600_000],
      ['traficom', 3600_000],
    ] as const) {
      db.prepare(
        'INSERT INTO scan_discovery (kind, key, detail, source, seen_ms) ' +
          "VALUES ('source', ?, '', ?, ?)",
      ).run(key, key, NOW - ageMs);
    }
  } finally {
    db.close();
  }
  const found = makeIo();
  await runMain(main, ctx, [], found.io);
  assert.match(
    stdoutText(found.out),
    /^ {2}Discovery {3}· ct 1h ago · traficom 1h ago$/m,
  );
});

// roadmap 6d-2 — the DOMAIN SCAN section's `Entries` row: `none` with no
// active scan entries, otherwise the count and the soonest expiry date
void test('check-all Entries row: none / N active with next expiry', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const none = makeIo();
  await runMain(main, ctx, [], none.io);
  assert.match(stdoutText(none.out), /^ {2}Entries {5}· none$/m);
  // a missing store renders unknown — the row never breaks the report
  dropStore(ctx);
  const unknown = makeIo();
  await runMain(main, ctx, [], unknown.io);
  assert.match(stdoutText(unknown.out), /^ {2}Entries {5}· unknown$/m);
  const db = openStore(ctx.dataDb);
  try {
    insertOrUpdateScanEntryRow(db, {
      brandKey: 'posti',
      expiresMs: NOW + 2 * 24 * 3600 * 1000,
      firstSeenMs: NOW,
      host: 'scan-scam.example.com',
      sessionId: '',
      source: 'scan',
      state: 'active',
      validatedMs: NOW,
    });
  } finally {
    db.close();
  }
  const found = makeIo();
  await runMain(main, ctx, [], found.io);
  assert.match(
    stdoutText(found.out),
    new RegExp(
      `^  Entries     · 1 active · next expiry ${formatLocalDate(NOW + 2 * 24 * 3600 * 1000)}$`,
      'm',
    ),
  );
});

// R4 pinning — the Cert/Backup/Listening rows the restructure hoists:
// the cert's DoT variants, the backup age/copy/LATE states and the
// Listening OK/NEW states (only `unknown` was pinned before)
void test('check-all Cert, Backup and Listening row variants', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = okFetch;
  const nowSec = Math.floor(FIXTURE_NOW / 1000);
  const negDays = Math.trunc(-nowSec / 86400);
  const certDaysLeft = Math.trunc(
    (Math.floor(Date.parse(X509_DATE) / 1000) - nowSec) / 86400,
  );

  // no certs and no backup.status → negative days + LOW + DoT missing,
  // Backup none, Listening OK (the '*' catch-all empties `ss`)
  const first = makeIo();
  await runMain(main, ctx, [], first.io);
  const text = stdoutText(first.out);
  assert.match(
    text,
    new RegExp(`^ {2}Cert {8}· ${negDays}d left LOW · DoT missing$`, 'm'),
  );
  assert.match(text, /^ {2}Backup {6}· none$/m);
  assert.match(text, /^ {2}Listening {3}· OK$/m);

  // the main cert only → real days left, no LOW, DoT still missing
  const mainDir = join(ctx.caddyAcmeDir, 'wildcard_.example.com');
  mkdirSync(mainDir, { recursive: true });
  const mainCrt = join(mainDir, 'wildcard_.example.com.crt');
  writeFileSync(mainCrt, TEST_CRT_PEM);
  const second = makeIo();
  await runMain(main, ctx, [], second.io);
  assert.match(
    stdoutText(second.out),
    new RegExp(`^ {2}Cert {8}· ${certDaysLeft}d left · DoT missing$`, 'm'),
  );

  // the same PEM at the dnsdist path → dotSame → no DoT suffix
  mkdirSync(ctx.dnsdistTlsDir, { recursive: true });
  writeFileSync(join(ctx.dnsdistTlsDir, 'wildcard.crt'), TEST_CRT_PEM);
  const third = makeIo();
  await runMain(main, ctx, [], third.io);
  assert.match(
    stdoutText(third.out),
    new RegExp(`^ {2}Cert {8}· ${certDaysLeft}d left$`, 'm'),
  );

  // the dnsdist cert alone → the DoT-days branch
  unlinkSync(mainCrt);
  const fourth = makeIo();
  await runMain(main, ctx, [], fourth.io);
  assert.match(
    stdoutText(fourth.out),
    new RegExp(
      `^ {2}Cert {8}· ${negDays}d left LOW · DoT ${certDaysLeft}d$`,
      'm',
    ),
  );

  // backup.status: a fresh multi-copy, then an old single copy → LATE
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 2 * 3600}\nCOUNT=3\nFREE=87\n`,
  );
  const fifth = makeIo();
  await runMain(main, ctx, [], fifth.io);
  assert.match(stdoutText(fifth.out), /^ {2}Backup {6}· 2h ago · 3 copies$/m);
  writeFileSync(
    join(ctx.adminAuditDir, 'backup.status'),
    `TS=${nowSec - 40 * 3600}\nCOUNT=1\n`,
  );
  const sixth = makeIo();
  await runMain(main, ctx, [], sixth.io);
  assert.match(
    stdoutText(sixth.out),
    /^ {2}Backup {6}· 40h ago · 1 copy · LATE$/m,
  );

  // an unexpected listening port → NEW <proto>/<port> (trailing space)
  ctx.dependencies.runner = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.ss]: () => ({
      stdout: 'tcp   LISTEN 0      128          0.0.0.0:12345      0.0.0.0:*\n',
    }),
    [programPaths.systemctl]: () => ({ stdout: 'active\n' }),
  }).runner;
  const seventh = makeIo();
  await runMain(main, ctx, [], seventh.io);
  assert.match(
    stdoutText(seventh.out),
    /^ {2}Listening {3}· NEW tcp\/12345 $/m,
  );
});
