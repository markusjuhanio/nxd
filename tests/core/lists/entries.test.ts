// Tests for core/lists/entries.ts — scanEntryAdd guards, the
// add/list/remove round trip, and the sweep's expire + republish.
// fixtureCtx supplies the store and the install/cp runner the bundle
// publish on every write needs; no real program runs.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  scanEntryAdd,
  scanEntryList,
  scanEntryPublish,
  scanEntryRemove,
  scanEntryRevalidationClose,
  sweepScanEntries,
} from '../../../core/lists/entries.ts';
import { insertOrUpdateScanEntryRow } from '../../../core/store/catalog.ts';
import { openStore, type ScanEntryRow } from '../../../core/store/db.ts';
import { FIXTURE_NOW, fixtureCtx } from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const seedBlock = (
  ctx: { dataDb: string },
  row: Partial<ScanEntryRow> & { host: string },
): void => {
  const db = openStore(ctx.dataDb);
  try {
    insertOrUpdateScanEntryRow(db, {
      brandKey: '',
      expiresMs: NOW + 7 * 24 * 3600 * 1000,
      firstSeenMs: NOW,
      sessionId: '',
      source: 'manual',
      state: 'active',
      validatedMs: NOW,
      ...row,
    });
  } finally {
    db.close();
  }
};

const auditLines = (ctx: { adminAuditDir: string }): string[] => {
  const path = join(ctx.adminAuditDir, 'data.log');
  if (!existsSync(path)) {
    return [];
  }
  return readFileSync(path, 'utf8').trimEnd().split('\n');
};

void test('scanEntryAdd rejects official, whitelisted, bad brand and bad days', async () => {
  const { ctx } = fixtureCtx();
  // an official brand domain (and a host below one) must never be blocked
  await assert.rejects(scanEntryAdd(ctx, 'nordea.fi', '', 7), {
    kind: 'invalid',
    message: 'official brand domain',
  });
  await assert.rejects(scanEntryAdd(ctx, 'www.nordea.fi', '', 7), {
    kind: 'invalid',
    message: 'official brand domain',
  });
  // a whitelisted name must never be blocked either — ||name^ covers below
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example.com^\n',
  );
  await assert.rejects(scanEntryAdd(ctx, 'sub.white.example.com', '', 7), {
    kind: 'invalid',
    message: 'whitelisted domain',
  });
  await assert.rejects(scanEntryAdd(ctx, 'ok.example.com', 'bogus', 7), {
    kind: 'invalid',
    message: 'unknown brand key: bogus',
  });
  for (const days of [0, 366, 1.5, Number.NaN]) {
    await assert.rejects(scanEntryAdd(ctx, 'ok.example.com', '', days), {
      kind: 'invalid',
      message: 'days must be a whole number 1-365',
    });
  }
  // none of the rejected adds wrote a row or an audit line
  assert.deepEqual(scanEntryList(ctx), []);
  assert.deepEqual(auditLines(ctx), []);
});

void test('scanEntryAdd writes the row, audits and republishes; re-add updates', async () => {
  const { ctx } = fixtureCtx();
  const first = await scanEntryAdd(ctx, 'Scam.Example.COM.', 'nordea', 10);
  assert.equal(first.existed, false);
  // canonicalized: lowercase, no trailing dot
  assert.equal(first.row.host, 'scam.example.com');
  assert.equal(first.row.brandKey, 'nordea');
  assert.equal(first.row.state, 'active');
  assert.equal(first.row.source, 'manual');
  assert.equal(first.row.firstSeenMs, NOW);
  assert.equal(first.row.expiresMs, NOW + 10 * 24 * 3600 * 1000);
  assert.match(
    auditLines(ctx).at(-1) ?? '',
    / scan-entries add scam\.example\.com$/,
  );
  // the add republished the bundle with blocklist.cdb
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'blocklist.cdb')));
  // a re-add of the same host reports existed and re-arms the row
  const second = await scanEntryAdd(ctx, 'scam.example.com', '', 30);
  assert.equal(second.existed, true);
  assert.equal(second.row.expiresMs, NOW + 30 * 24 * 3600 * 1000);
  const rows = scanEntryList(ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.brandKey, '');
  // first_seen survived the re-add
  assert.equal(rows[0]?.firstSeenMs, NOW);
});

void test('scanEntryRemove closes the row and audits; a ghost is not-found', async () => {
  const { ctx } = fixtureCtx();
  await scanEntryAdd(ctx, 'scam.example.com', '', 7);
  const host = await scanEntryRemove(ctx, 'SCAM.example.com');
  assert.equal(host, 'scam.example.com');
  const rows = scanEntryList(ctx);
  assert.equal(rows[0]?.state, 'closed');
  assert.match(
    auditLines(ctx).at(-1) ?? '',
    / scan-entries remove scam\.example\.com$/,
  );
  // removing again hits no live entry
  await assert.rejects(scanEntryRemove(ctx, 'scam.example.com'), {
    kind: 'not-found',
    message: 'no scan entry: scam.example.com',
  });
  await assert.rejects(scanEntryRemove(ctx, 'never.example.com'), {
    kind: 'not-found',
    message: 'no scan entry: never.example.com',
  });
});

void test('sweepScanEntries expires due rows and republishes; no-op otherwise', async () => {
  const { ctx } = fixtureCtx();
  // nothing in the store → no write, no publish, no audit
  assert.deepEqual(await sweepScanEntries(ctx), { expired: 0 });
  assert.deepEqual(auditLines(ctx), []);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
  // one active row already past expiry, one still live
  seedBlock(ctx, { expiresMs: NOW - 1000, host: 'old.example.com' });
  seedBlock(ctx, { expiresMs: NOW + 1000, host: 'live.example.com' });
  assert.deepEqual(await sweepScanEntries(ctx), { expired: 1 });
  const rows = scanEntryList(ctx);
  assert.equal(
    rows.find((r) => r.host === 'old.example.com')?.state,
    'expired',
  );
  assert.equal(
    rows.find((r) => r.host === 'live.example.com')?.state,
    'active',
  );
  assert.match(auditLines(ctx).at(-1) ?? '', / scan-entries expire$/);
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'blocklist.cdb')));
  // a second sweep finds nothing due — no new audit line
  const before = auditLines(ctx).length;
  assert.deepEqual(await sweepScanEntries(ctx), { expired: 0 });
  assert.equal(auditLines(ctx).length, before);
});

// roadmap 6d-2 — scanEntryPublish: the pipeline's auto-publish shares
// scanEntryAdd's guards but writes source 'scan' with the 7-day default
// expiry, and never resurrects a 'closed' row
void test('scanEntryPublish writes a source scan row with the default expiry', async () => {
  const { ctx } = fixtureCtx();
  const result = await scanEntryPublish(ctx, {
    brandKey: 'posti',
    firstSeenMs: NOW - 3600 * 1000,
    host: 'Posti-Scam.Example.COM.',
    sessionId: 'devin-session1',
  });
  assert.equal(result.published, true);
  // canonicalized host, source 'scan', the session id and the scan-time
  // first_seen survive; expiry is the 7-day default, owner-overridable
  assert.equal(result.row.host, 'posti-scam.example.com');
  assert.equal(result.row.source, 'scan');
  assert.equal(result.row.state, 'active');
  assert.equal(result.row.brandKey, 'posti');
  assert.equal(result.row.sessionId, 'devin-session1');
  assert.equal(result.row.firstSeenMs, NOW - 3600 * 1000);
  assert.equal(result.row.expiresMs, NOW + 7 * 24 * 3600 * 1000);
  assert.equal(result.row.validatedMs, NOW);
  assert.match(
    auditLines(ctx).at(-1) ?? '',
    / scan-entries publish posti-scam\.example\.com$/,
  );
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'blocklist.cdb')));
});

void test('scanEntryPublish never resurrects a closed row', async () => {
  const { ctx } = fixtureCtx();
  seedBlock(ctx, { host: 'gone.example.com', state: 'closed' });
  const result = await scanEntryPublish(ctx, {
    brandKey: 'posti',
    firstSeenMs: NOW,
    host: 'gone.example.com',
    sessionId: 'devin-session1',
  });
  assert.equal(result.published, false);
  assert.equal(result.row.state, 'closed');
  // no write, no audit line, no publish
  assert.deepEqual(auditLines(ctx), []);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
  // an expired or active row is no veto — the publish re-arms it
  seedBlock(ctx, { host: 'expired.example.com', state: 'expired' });
  const rearmed = await scanEntryPublish(ctx, {
    brandKey: 'posti',
    firstSeenMs: NOW,
    host: 'expired.example.com',
    sessionId: 'devin-session1',
  });
  assert.equal(rearmed.published, true);
  assert.equal(rearmed.row.state, 'active');
});

void test('scanEntryPublish never overwrites an active manual row', async () => {
  const { ctx } = fixtureCtx();
  // the owner added this host by hand with a 30-day expiry; an in-flight
  // scan finishing with a candidate verdict must not shrink it to 7 days
  // or re-tag it as scan-sourced
  seedBlock(ctx, {
    expiresMs: NOW + 30 * 24 * 3600 * 1000,
    host: 'manual.example.com',
    source: 'manual',
  });
  const result = await scanEntryPublish(ctx, {
    brandKey: 'posti',
    firstSeenMs: NOW,
    host: 'manual.example.com',
    sessionId: 'devin-session1',
  });
  assert.equal(result.published, false);
  assert.equal(result.row.source, 'manual');
  assert.equal(result.row.expiresMs, NOW + 30 * 24 * 3600 * 1000);
  // no write, no audit line, no publish
  assert.deepEqual(auditLines(ctx), []);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
});

void test('scanEntryPublish shares the scanEntryAdd guards', async () => {
  const { ctx } = fixtureCtx();
  const input = {
    brandKey: 'posti',
    firstSeenMs: NOW,
    host: 'nordea.fi',
    sessionId: 'devin-session1',
  };
  await assert.rejects(scanEntryPublish(ctx, input), {
    kind: 'invalid',
    message: 'official brand domain',
  });
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example.com^\n',
  );
  await assert.rejects(
    scanEntryPublish(ctx, { ...input, host: 'sub.white.example.com' }),
    { kind: 'invalid', message: 'whitelisted domain' },
  );
  await assert.rejects(
    scanEntryPublish(ctx, {
      ...input,
      brandKey: 'bogus',
      host: 'ok.example.com',
    }),
    { kind: 'invalid', message: 'unknown brand key: bogus' },
  );
  assert.deepEqual(scanEntryList(ctx), []);
  assert.deepEqual(auditLines(ctx), []);
});

// roadmap 6d-2 — scanEntryRevalidationClose: a rejected rescan closes the
// active entry early; a missing, closed or expired row is a no-op
void test('scanEntryRevalidationClose closes an active row and republishes', async () => {
  const { ctx } = fixtureCtx();
  seedBlock(ctx, { host: 'scan.example.com', source: 'scan' });
  await scanEntryRevalidationClose(ctx, 'SCAN.example.com');
  assert.equal(scanEntryList(ctx)[0]?.state, 'closed');
  assert.match(
    auditLines(ctx).at(-1) ?? '',
    / scan-entries close scan\.example\.com$/,
  );
  assert.ok(existsSync(join(ctx.bundleDir, 'current', 'blocklist.cdb')));
});

void test('scanEntryRevalidationClose never closes a manual row', async () => {
  const { ctx } = fixtureCtx();
  // an owner re-add after the scan row was removed converts the host to
  // manual; a stale revalidation verdict must leave it alone
  seedBlock(ctx, {
    expiresMs: NOW + 30 * 24 * 3600 * 1000,
    host: 'manual.example.com',
    source: 'manual',
  });
  await scanEntryRevalidationClose(ctx, 'manual.example.com');
  const rows = scanEntryList(ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.state, 'active');
  assert.equal(rows[0]?.source, 'manual');
  assert.deepEqual(auditLines(ctx), []);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
});

void test('scanEntryRevalidationClose is a no-op for missing, closed or expired rows', async () => {
  const { ctx } = fixtureCtx();
  seedBlock(ctx, { host: 'closed.example.com', state: 'closed' });
  seedBlock(ctx, { host: 'expired.example.com', state: 'expired' });
  await scanEntryRevalidationClose(ctx, 'missing.example.com');
  await scanEntryRevalidationClose(ctx, 'closed.example.com');
  await scanEntryRevalidationClose(ctx, 'expired.example.com');
  const rows = scanEntryList(ctx);
  assert.equal(
    rows.find((r) => r.host === 'closed.example.com')?.state,
    'closed',
  );
  assert.equal(
    rows.find((r) => r.host === 'expired.example.com')?.state,
    'expired',
  );
  // no write happened: no audit line, no publish
  assert.deepEqual(auditLines(ctx), []);
  assert.equal(existsSync(join(ctx.bundleDir, 'current')), false);
});
