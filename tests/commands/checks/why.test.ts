// Tests for commands/checks/why.ts — output/exit through runMain on
// the cdb bundle fixtures (getWhy's typed data is in
// tests/core/checks/domain.test.ts). No Pi-hole handlers at all.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/why.ts';
import { buildCategoryMask } from '../../../core/cdb/records.ts';
import { buildListFileName } from '../../../core/lists/sources.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { replaceListSourceRows } from '../../../core/store/tables/lists.ts';
import {
  blkEntry,
  dotIps,
  fixtureCtx,
  makeIo,
  ownRows,
  seedBundle,
  seedSafesearchRows,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const ADS = buildCategoryMask(['ads']);

// %-10s label rows like the other checks commands
const wrow = (label: string, value: string): string =>
  `  ${label.padEnd(10)} · ${value}\n`;

void test('why usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: why <account> <user> <profile> <domain>\n',
  );
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '', 'x.com'], io), 1);
  assert.equal(
    stderrText(err),
    'usage: why <account> <user> <profile> <domain>\nusage: why <account> <user> <profile> <domain>\n',
  );
  // invalid profile name
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'BAD!', 'x.com'], r2.io),
    1,
  );
  assert.equal(stderrText(r2.err), 'invalid name: BAD!\n');
  // invalid domain
  const r3 = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['a1x', 'liisa', 'default', 'not a domain'],
      r3.io,
    ),
    1,
  );
  assert.equal(stderrText(r3.err), 'invalid domain: not a domain\n');
  // no profile row for the pair
  const r4 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'nosuch', 'example.com'], r4.io),
    1,
  );
  assert.equal(stderrText(r4.err), 'profile not found: a1x/liisa/nosuch\n');
  assert.equal(stdoutText(r4.out), '');
});

void test('why missing bundle and missing record', async () => {
  const { ctx } = fixtureCtx();
  ctx.dependencies.dotQuery = dotIps([]);
  // no bundle seeded → the users.cdb read reports not-found
  const r1 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], r1.io),
    1,
  );
  assert.match(stderrText(r1.err), /bundle file missing: .*users\.cdb/);
  // an empty users.cdb → the profile's record is missing
  seedBundle(ctx, { users: [] });
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], r2.io),
    1,
  );
  assert.equal(
    stderrText(r2.err),
    'profile not in users.cdb: a1x/liisa/default\n',
  );
});

void test('why blocked answer with own deny + lists', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: '',
      kind: 'exact',
      level: 'profile',
      name: 'doubleclick.net',
      profile: 'default',
      user: 'liisa',
    },
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  ctx.dependencies.dotQuery = dotIps(['0.0.0.0']);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['a1x', 'liisa', 'default', 'doubleclick.net'],
      io,
    ),
    0,
  );
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    'why a1x/liisa/default doubleclick.net\n' +
      wrow('categories', 'ads, threat') +
      wrow('own allow', '-') +
      wrow('own deny', 'doubleclick.net') +
      wrow('lists', 'ads') +
      wrow('list urls', '-') +
      wrow('safesearch', '-') +
      wrow('answer', '0.0.0.0 (blocked)') +
      wrow('reason', 'own deny rule'),
  );
});

void test('why own allow wins over own deny and the blocklist', async () => {
  const { ctx } = fixtureCtx();
  // an exact allow and a regex deny on the same name (a same-kind
  // deny would never reach the record — the allow wins at merge
  // time), plus a blocklist hit — the reason follows precedence:
  // allow > deny > blocklist > default allowed
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'allow',
      comment: '',
      kind: 'exact',
      level: 'profile',
      name: 'doubleclick.net',
      profile: 'default',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: '',
      kind: 'regex',
      level: 'profile',
      name: 'doubleclick.net',
      profile: 'default',
      user: 'liisa',
    },
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  ctx.dependencies.dotQuery = dotIps(['203.0.113.5']);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['a1x', 'liisa', 'default', 'doubleclick.net'],
      io,
    ),
    0,
  );
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('own allow', 'doubleclick.net')));
  assert.ok(text.includes(wrow('own deny', '*.doubleclick.net')));
  assert.ok(text.includes(wrow('lists', 'ads')));
  assert.ok(text.includes(wrow('reason', 'own allow rule')));
});

void test('why list-hit shows the count and the indented url line', async () => {
  const { ctx } = fixtureCtx();
  const url = 'https://lists.example.com/ads.txt';
  // the replaceListSourceRows + buildListFileName fixture pattern: one ads row and
  // its downloaded file holding the exact host line
  mkdirSync(ctx.listsDir, { recursive: true });
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(db, [{ category: 'ads', url }]);
  } finally {
    db.close();
  }
  writeFileSync(
    join(ctx.listsDir, buildListFileName(url)),
    'doubleclick.net\n',
  );
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  ctx.dependencies.dotQuery = dotIps(['0.0.0.0']);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['a1x', 'liisa', 'default', 'doubleclick.net'],
      io,
    ),
    0,
  );
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    'why a1x/liisa/default doubleclick.net\n' +
      wrow('categories', 'ads, threat') +
      wrow('own allow', '-') +
      wrow('own deny', '-') +
      wrow('lists', 'ads') +
      wrow('list urls', '1') +
      `    ads · ${url}\n` +
      wrow('safesearch', '-') +
      wrow('answer', '0.0.0.0 (blocked)') +
      wrow('reason', 'blocklist'),
  );
});

void test('why threat block without a list source has no list urls', async () => {
  const { ctx } = fixtureCtx();
  // a threat below-record straight in the cdb that no list row matches —
  // the row is exactly `list urls · -`
  seedBundle(ctx, {
    blocklist: [blkEntry('evil.example.com', 0, buildCategoryMask(['threat']))],
  });
  ctx.dependencies.dotQuery = dotIps(['0.0.0.0']);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['a1x', 'liisa', 'default', 'evil.example.com'],
      io,
    ),
    0,
  );
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('lists', 'threat')));
  assert.ok(text.includes(wrow('list urls', '-')));
  assert.ok(!text.includes('    threat · '));
});

void test('why kids SafeSearch answer', async () => {
  const { ctx } = fixtureCtx();
  // the stored addresses the kids check matches the live answer against
  seedSafesearchRows(ctx, [
    {
      ips: '146.75.32.157,216.58.214.174',
      target: 'forcesafesearch.google.com',
    },
  ]);
  seedBundle(ctx);
  ctx.dependencies.dotQuery = dotIps(['146.75.32.157']);
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'kids', 'www.google.com'], io),
    0,
  );
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('safesearch', 'yes (answered by dnsdist)')));
  assert.ok(text.includes(wrow('answer', '146.75.32.157')));
  assert.ok(text.includes(wrow('reason', 'SafeSearch')));
});

void test('why no answer', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  ctx.dependencies.dotQuery = dotIps([]);
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', 'default', 'example.com'], io),
    0,
  );
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('categories', 'ads, threat')));
  assert.ok(text.includes(wrow('lists', '-')));
  assert.ok(text.includes(wrow('answer', 'no answer')));
  assert.ok(
    text.includes('no address (name does not exist, or the query failed)'),
  );
});
