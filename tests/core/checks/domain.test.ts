// Tests for core/checks/domain.ts — getWhy's typed data + NxdError kinds
// on the cdb bundle fixtures (output rows live in
// tests/commands/checks/why.test.ts). No Pi-hole handlers: the bundle
// decision comes from seeded current/*.cdb, the live answer from the
// ctx.dependencies.dotQuery fake (the in-process DoT probe since S3).

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { ListCategory } from '../../../core/store/tables/lists.ts';
import type { OwnDomainRow } from '../../../core/store/tables/own-domains.ts';

import { buildCategoryMask } from '../../../core/cdb/records.ts';
import { getWhy } from '../../../core/checks/domain.ts';
import { buildListFileName } from '../../../core/lists/sources.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore } from '../../../core/store/db.ts';
import { replaceListSourceRows } from '../../../core/store/tables/lists.ts';
import {
  blkEntry,
  fixtureCtx,
  ownRows,
  seedBundle,
  seedSafesearchRows,
} from '../../helpers.ts';

const ADS = buildCategoryMask(['ads']);
const THREAT = buildCategoryMask(['threat']);

// list rows + their downloaded files under ctx.listsDir — the same
// seeding pattern as the provenance/blocklist tests
const seedLists = (
  ctx: ServerContext,
  lists: { category: ListCategory; text: string; url: string }[],
): void => {
  mkdirSync(ctx.listsDir, { recursive: true });
  const db = openStore(ctx.dataDb);
  try {
    replaceListSourceRows(
      db,
      lists.map((l) => ({ category: l.category, url: l.url })),
    );
  } finally {
    db.close();
  }
  for (const l of lists) {
    writeFileSync(join(ctx.listsDir, buildListFileName(l.url)), l.text);
  }
};

// liisa's default-profile own-domain row (a1x/liisa/default) — the
// most common shape in these tests; override fields as needed
const ownRow = (
  level: OwnDomainRow['level'],
  over: Partial<OwnDomainRow> = {},
): OwnDomainRow => ({
  acct: 'a1x',
  action: 'deny',
  comment: '',
  kind: 'exact',
  level,
  name: 'doubleclick.net',
  profile: 'default',
  user: 'liisa',
  ...over,
});

// the DoT answers keyed by query name; a missing key resolves [] like
// an empty/failed probe (live reads '').
const dotOnly = (ctx: ServerContext, answers: Record<string, string[]>) => {
  ctx.dependencies.dotQuery = ({ name }) =>
    Promise.resolve(answers[name] ?? []);
};

void test('getWhy typed rows — blocklist decision', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  dotOnly(ctx, { 'doubleclick.net': ['0.0.0.0'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'DoubleClick.NET.',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.user, 'a1x/liisa');
  assert.equal(d.profile, 'default');
  assert.equal(d.domain, 'doubleclick.net'); // lowercased, dot stripped
  assert.equal(d.categories, 'ads, threat'); // the profile's set
  assert.equal(d.lists, 'ads'); // categories containing the name
  assert.equal(d.ownAllow, '-');
  assert.equal(d.ownDeny, '-');
  assert.equal(d.safeSearch, false);
  assert.equal(d.liveAnswer, '0.0.0.0');
  // no list rows seeded — a blocklist hit without a list file has no sources
  assert.deepEqual(d.sources, []);
});

void test('getWhy — a matching list file maps back to its url', async () => {
  const { ctx } = fixtureCtx();
  seedLists(ctx, [
    {
      category: 'ads',
      text: '! header\n||doubleclick.net^\n',
      url: 'https://lists.example.org/ads.txt',
    },
    {
      // a list in a category the profile does not use is not reported
      category: 'gambling',
      text: 'doubleclick.net\n',
      url: 'https://lists.example.org/gambling.txt',
    },
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  dotOnly(ctx, { 'doubleclick.net': ['0.0.0.0'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'doubleclick.net',
    profile: 'default',
    user: 'liisa',
  });
  assert.deepEqual(d.sources, [
    { category: 'ads', url: 'https://lists.example.org/ads.txt' },
  ]);
});

void test('getWhy — a threat block with no list-file source has no sources', async () => {
  const { ctx } = fixtureCtx();
  // a threat below-record can sit in the cdb while no downloaded list
  // names the host (e.g. the list changed since the bundle was built)
  seedBundle(ctx, {
    blocklist: [blkEntry('scam.example.com', 0, THREAT)],
  });
  dotOnly(ctx, { 'scam.example.com': ['0.0.0.0'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'www.scam.example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.lists, 'threat'); // the decision still matches…
  assert.deepEqual(d.sources, []); // …but there is no source list url
});

void test('getWhy — own deny beats the blocklist', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [ownRow('profile')]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  dotOnly(ctx, { 'doubleclick.net': ['0.0.0.0'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'doubleclick.net',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.ownDeny, 'doubleclick.net');
  assert.equal(d.lists, 'ads'); // the name is still listed
  assert.equal(d.liveAnswer, '0.0.0.0');
});

void test('getWhy — own allow beats deny and blocklist', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    // allow exact + deny regex on the same name: different kinds, so
    // both survive the generator's allow-wins merge into the record
    ownRow('profile', {
      action: 'allow',
      name: 'allow.example.com',
    }),
    ownRow('profile', {
      kind: 'regex',
      name: 'allow.example.com',
    }),
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('allow.example.com', ADS)] });
  dotOnly(ctx, { 'allow.example.com': ['192.0.2.1'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'allow.example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.ownAllow, 'allow.example.com');
  assert.equal(d.ownDeny, '*.allow.example.com'); // both rules exist…
  assert.equal(d.lists, 'ads'); // …and the name is listed…
  assert.equal(d.liveAnswer, '192.0.2.1'); // …allow still wins in the command's reason
});

void test('getWhy — allowed name', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  dotOnly(ctx, { 'example.com': ['192.0.2.1'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.lists, '-');
  assert.equal(d.liveAnswer, '192.0.2.1');
  assert.equal(d.safeSearch, false);
  // no blocklist match at all — the provenance scan never runs
  assert.deepEqual(d.sources, []);
});

void test('getWhy — kids SafeSearch answer', async () => {
  const { ctx } = fixtureCtx();
  // the stored addresses the kids check matches the live answer against
  seedSafesearchRows(ctx, [
    { ips: '146.75.32.157', target: 'forcesafesearch.google.com' },
  ]);
  seedBundle(ctx);
  dotOnly(ctx, { 'www.google.com': ['146.75.32.157'] });
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'www.google.com',
    profile: 'kids',
    user: 'liisa',
  });
  assert.equal(d.safeSearch, true);
  assert.equal(d.liveAnswer, '146.75.32.157');
});

void test('getWhy — no answer', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  dotOnly(ctx, {});
  const d = await getWhy(ctx, {
    account: 'a1x',
    domain: 'example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.liveAnswer, '');
  assert.equal(d.safeSearch, false);
});

void test('getWhy — missing bundle file is loud', async () => {
  const { ctx } = fixtureCtx();
  dotOnly(ctx, {});
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'default',
      user: 'liisa',
    }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.match(e.message, /bundle file missing: .*users\.cdb/);
      return true;
    },
  );
});

void test('getWhy — profile missing from users.cdb is loud', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { users: [] });
  dotOnly(ctx, {});
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'default',
      user: 'liisa',
    }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not in users.cdb: a1x/liisa/default');
      return true;
    },
  );
});

void test('getWhy error kinds', async () => {
  const { ctx } = fixtureCtx();
  dotOnly(ctx, {});
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'BAD!',
      user: 'liisa',
    }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'invalid');
      assert.equal(e.message, 'invalid name: BAD!');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'default',
      user: 'liisa',
    }),
    // 'x.com' is fine; no bundle seeded → not-found, not the profile path
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'not a domain',
      profile: 'default',
      user: 'liisa',
    }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'invalid');
      assert.equal(e.message, 'invalid domain: not a domain');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'nosuch',
      user: 'liisa',
    }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: a1x/liisa/nosuch');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, {
      account: 'a1x',
      domain: 'x.com',
      profile: 'default',
      user: 'ghost',
    }),
    (e: unknown) => {
      // why has no user="…" check: an unknown user hits the row lookup
      // and reports the pair's profile key ('profile not found', not
      // requireUser's 'user not found').
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: a1x/ghost/default');
      return true;
    },
  );
});
