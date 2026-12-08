// Tests for commands/checks/scan-entries.ts — arg validation and the
// list/add/remove output shapes. fixtureCtx supplies the store and the
// install/cp runner the publish on every write needs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';

import { main } from '../../../commands/checks/scan-entries.ts';
import { formatLocalDate } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  getScanQueueRow,
  openScanQueue,
  scanQueueDbPath,
} from '../../../core/scamwatch/queue.ts';
import {
  FIXTURE_NOW,
  fixtureCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const DAY = 24 * 3600 * 1000;

void test('scan-entries usage errors', async () => {
  const { ctx } = fixtureCtx();
  for (const args of [
    ['add'],
    ['add', 'a.example.com', 'brand', '7', 'extra'],
    ['remove'],
    ['remove', 'a.example.com', 'extra'],
    ['bogus'],
  ]) {
    const { err, io, out } = makeIo();
    assert.equal(await runMain(main, ctx, args, io), 1);
    assert.equal(
      stderrText(err),
      'usage: scan-entries [add <domain> [brand-key] [days] | remove <domain>]\n',
    );
    assert.equal(stdoutText(out), '');
  }
});

void test('scan-entries with no rows prints the empty marker', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(stdoutText(out), 'scan-entries\n  -\n');
});

void test('add prints added/updated with the expiry date; list shows the row', async () => {
  const { ctx } = fixtureCtx();
  const add = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['add', 'scam.example.com', 'nordea', '10'],
      add.io,
    ),
    0,
  );
  assert.equal(
    stdoutText(add.out),
    `added scam.example.com · expires ${formatLocalDate(FIXTURE_NOW + 10 * DAY)}\n`,
  );
  // a re-add of the same host reports 'updated'
  const readd = makeIo();
  assert.equal(
    await runMain(main, ctx, ['add', 'scam.example.com'], readd.io),
    0,
  );
  assert.equal(
    stdoutText(readd.out),
    `updated scam.example.com · expires ${formatLocalDate(FIXTURE_NOW + 7 * DAY)}\n`,
  );
  const list = makeIo();
  assert.equal(await runMain(main, ctx, [], list.io), 0);
  const text = stdoutText(list.out);
  assert.ok(text.startsWith('scan-entries\n'));
  assert.ok(
    text.includes(
      `  scam.example.com · - · active · expires ${formatLocalDate(FIXTURE_NOW + 7 * DAY)} · manual\n`,
    ),
  );
});

void test('remove prints removed; a ghost row exits 1 with the not-found text', async () => {
  const { ctx } = fixtureCtx();
  assert.equal(
    await runMain(main, ctx, ['add', 'scam.example.com'], makeIo().io),
    0,
  );
  const rm = makeIo();
  assert.equal(
    await runMain(main, ctx, ['remove', 'scam.example.com'], rm.io),
    0,
  );
  assert.equal(stdoutText(rm.out), 'removed scam.example.com\n');
  const ghost = makeIo();
  assert.equal(
    await runMain(main, ctx, ['remove', 'scam.example.com'], ghost.io),
    1,
  );
  assert.equal(stderrText(ghost.err), 'no scan entry: scam.example.com\n');
});

void test('add marks the matching unreviewed scan row as reviewed', async () => {
  const { ctx } = fixtureCtx();
  const db = openScanQueue(ctx);
  try {
    db.prepare(
      'INSERT INTO scan_queue (host, budget_host, lane, state, outcome, verdict, ' +
        'report_count, scan_started_ms, scan_finished_ms, cache_until_ms, session_id, ' +
        'acus, cost, error, source, reviewed_ms, created_ms, updated_ms) ' +
        "VALUES ('scam.example.com', 'scam.example.com', 'background', 'done', 'scam', " +
        "'review', 1, 1, 1, 0, '', NULL, NULL, '', 'phishtank', 0, 1, 1)",
    ).run();
  } finally {
    db.close();
  }

  assert.equal(
    await runMain(main, ctx, ['add', 'scam.example.com'], makeIo().io),
    0,
  );

  const check = openScanQueue(ctx);
  try {
    const row = getScanQueueRow(check, 'scam.example.com');
    assert.ok(row !== undefined);
    assert.notEqual(row.reviewedMs, 0);
  } finally {
    check.close();
  }
});

void test('add does not create the scan queue DB when none exists', async () => {
  const { ctx } = fixtureCtx();
  assert.equal(
    await runMain(main, ctx, ['add', 'other.example.com'], makeIo().io),
    0,
  );
  assert.equal(existsSync(scanQueueDbPath(ctx)), false);
});
