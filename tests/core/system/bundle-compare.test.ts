// Tests for core/system/bundle-compare.ts — the pre-stage-C gate:
// deterministic per-list sampling with the name + nxdcmp.<name>
// probes, the registration gate (ECS/path/SNI → refused), dig verdict
// classification, differ records, missing users.cdb records, the
// dead-Pi-hole preflight and the Pi-hole↔store drift counts. dig and
// pihole-FTL are faked; the store/bundle fixtures are the shared
// helpers (seedBundle's users.cdb comes from usersCdbEntries, so the
// fixtures cannot disagree with the generator).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { CdbEntry } from '../../../core/cdb/write.ts';
import type { ListCategory, OwnDomainRow } from '../../../core/store/db.ts';
import type { ProfileRow } from '../../../core/store/import.ts';
import type { SpawnHandler } from '../../helpers.ts';

import { categoryMask } from '../../../core/cdb/records.ts';
import { listFileName } from '../../../core/lists/sources.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { openStore, replaceListRows } from '../../../core/store/db.ts';
import { compareBundle } from '../../../core/system/bundle-compare.ts';
import {
  bin,
  blkEntry,
  fixtureCtx,
  fixtureRows,
  makeCtx,
  makeRunner,
  ownRows,
  seedBundle,
  seedStore,
} from '../../helpers.ts';

const ADS = categoryMask(['ads']);
const LIST_URL = 'https://big.oisd.nl';
const TIF_URL =
  'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.txt';
const PRO_URL =
  'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt';
const F = '\x1f'; // the shared char(31) field separator (db.ts SEP)

const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};

// adlist row → id, address, enabled
const ad = (id: number, url: string, enabled: number): string =>
  hex(`${id}${F}${url}${F}${enabled}`);

// domainlist row → id, type, domain, enabled, comment
const dl = (
  id: number,
  type: number,
  domain: string,
  enabled: number,
  comment: string,
): string => hex(`${id}${F}${type}${F}${domain}${F}${enabled}${F}${comment}`);

// *_by_group link row → row_id, group_id, group name
const lk = (rowId: number, gid: number, name: string): string =>
  hex(`${rowId}${F}${gid}${F}${name}`);

// One pihole-FTL handler for every gravity.db query the compare makes:
// client groups (group_concat), the two adlist queries and the two
// domainlist queries. 'adlist_by_group'/'domainlist_by_group' must be
// matched before the bare 'FROM adlist'/'FROM domainlist' prefixes.
const piHandler = (opts: {
  adlist?: string;
  adlistLinks?: string;
  clientGroups?: Record<string, string>;
  domainlist?: string;
  domainlistLinks?: string;
}): SpawnHandler => {
  return (argv) => {
    const sql = argv.at(-1) ?? '';
    if (sql.includes('group_concat')) {
      const m = /c\.ip='([^']+)'/.exec(sql);
      return { stdout: `${opts.clientGroups?.[m?.[1] ?? ''] ?? ''}\n` };
    }
    if (sql.includes('adlist_by_group')) {
      return { stdout: opts.adlistLinks ?? '' };
    }
    if (sql.includes('FROM adlist')) {
      return { stdout: opts.adlist ?? '' };
    }
    if (sql.includes('domainlist_by_group')) {
      return { stdout: opts.domainlistLinks ?? '' };
    }
    if (sql.includes('FROM domainlist')) {
      return { stdout: opts.domainlist ?? '' };
    }
    return { stdout: '' };
  };
};

// dig's text output for one answer — the shape classifyDig parses:
// the status comment line, the answer section with A records.
const digText = (qname: string, status: string, addrs: string[]): string => {
  let s =
    `;; ->>HEADER<<- opcode: QUERY, status: ${status}, id: 1\n` +
    `;; flags: qr rd ra; QUERY: 1, ANSWER: ${addrs.length}, ` +
    `AUTHORITY: 0, ADDITIONAL: 1\n\n` +
    `;; QUESTION SECTION:\n;${qname}. IN A\n\n`;
  if (addrs.length > 0) {
    s += ';; ANSWER SECTION:\n';
    for (const a of addrs) {
      s += `${qname}. 0 IN A ${a}\n`;
    }
  }
  return s;
};

type DigSpec =
  | 'allowed'
  | 'blocked'
  | {
      a?: string[];
      code?: number;
      status?: string;
      stderr?: string;
    };

// dig handler: the answer callback sees the qname (argv.at(-2)) and
// the +subnet argument; 'allowed' = NOERROR empty, 'blocked' =
// NOERROR + A 0.0.0.0, an object gives status/addrs or a non-zero
// exit. Unanswered qnames default through the callback.
const digFake = (
  answer: (qname: string, subnet: string) => DigSpec,
): SpawnHandler => {
  return (argv) => {
    const qname = argv.at(-2) ?? '';
    const subnet = argv.find((a) => a.startsWith('+subnet=')) ?? '';
    const spec = answer(qname, subnet);
    if (typeof spec === 'object') {
      if (spec.code !== undefined) {
        return { code: spec.code, stderr: spec.stderr ?? '' };
      }
      return {
        stdout: digText(qname, spec.status ?? 'NOERROR', spec.a ?? []),
      };
    }
    return {
      stdout: digText(qname, 'NOERROR', spec === 'blocked' ? ['0.0.0.0'] : []),
    };
  };
};

interface CmpOpts {
  adlist?: string;
  adlistLinks?: string;
  blocklist?: CdbEntry[];
  clientGroups?: Record<string, string>;
  dig?: (qname: string, subnet: string) => DigSpec;
  domainlist?: string;
  domainlistLinks?: string;
  listFiles?: Record<string, string>;
  lists?: { category: ListCategory; url: string }[];
  own?: OwnDomainRow[];
}

// fixtureCtx (seeded store, 4 profiles) + own rows BEFORE seedBundle
// so users.cdb carries them + the blocklist seed + lists rows/files +
// the dig/pihole-FTL runner. Returns the spawn calls for argv digs.
const cmpCtx = (opts: CmpOpts = {}) => {
  const t = fixtureCtx();
  if (opts.own !== undefined) {
    ownRows(t.ctx, opts.own);
  }
  seedBundle(t.ctx, { blocklist: opts.blocklist ?? [] });
  if (opts.lists !== undefined) {
    const db = openStore(t.ctx.dataDb);
    try {
      replaceListRows(db, opts.lists);
    } finally {
      db.close();
    }
  }
  mkdirSync(t.ctx.listsDir, { recursive: true });
  for (const [url, text] of Object.entries(opts.listFiles ?? {})) {
    writeFileSync(join(t.ctx.listsDir, listFileName(url)), text);
  }
  const { calls, runner } = makeRunner({
    [bin.dig]: digFake(opts.dig ?? (() => 'allowed')),
    [bin.piholeFtl]: piHandler(opts),
  });
  t.ctx.runner = runner;
  return { calls, ctx: t.ctx, dir: t.dir };
};

const digCalls = (calls: { argv: string[] }[]) =>
  calls.filter((c) => c.argv[0] === bin.dig);

void test('clean run: agreed verdicts, coverage and counts', async () => {
  const { calls, ctx } = cmpCtx({
    adlist: `${ad(1, LIST_URL, 1)}\n`,
    adlistLinks: `${lk(1, 1, 'Default')}\n`,
    blocklist: [
      blkEntry('below.example.com', 0, ADS),
      blkEntry('exact.example.com', ADS, 0),
    ],
    clientGroups: {
      '10.200.1.1': 'Default,ads',
      '10.200.1.2': 'Kids',
      '10.201.1.1': 'Default',
    },
    dig: (q) => {
      if (q === 'below.example.com' || q === 'nxdcmp.below.example.com') {
        return 'blocked';
      }
      if (q === 'exact.example.com') {
        return 'blocked';
      }
      return 'allowed'; // nxdcmp.exact.example.com: exact-only entry
    },
    listFiles: {
      [LIST_URL]: '||below.example.com^\nexact.example.com\n',
    },
    lists: [{ category: 'ads', url: LIST_URL }],
  });
  const r = await compareBundle(ctx, { perList: 150 });
  assert.equal(r.bundleVersion, null); // seedBundle writes no MANIFEST
  assert.equal(r.counts.names, 2);
  assert.equal(r.counts.listNames, 2);
  assert.equal(r.counts.ownNames, 0);
  assert.equal(r.counts.profiles, 4);
  assert.equal(r.counts.refused, 0);
  assert.equal(r.counts.missingRecords, 0);
  // 2 names × 2 probes × 4 profiles
  assert.equal(r.counts.pairs, 16);
  assert.equal(r.counts.blocked, 12);
  assert.equal(r.counts.allowed, 4);
  assert.equal(r.counts.differ, 0);
  assert.equal(r.counts.errors, 0);
  assert.equal(r.drift.total, 0);
  assert.deepEqual(r.differs, []);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.lists, [
    {
      category: 'ads',
      found: 2,
      missing: false,
      sampled: 2,
      url: LIST_URL,
    },
  ]);
  assert.deepEqual(
    r.profiles.map((p) => [p.label, p.status, p.ecs, p.groups]),
    [
      ['a1x_liisa/default', 'compared', '10.200.1.1', 'Default,ads'],
      ['a1x_liisa/kids', 'compared', '10.200.1.2', 'Kids'],
      ['a1x_matti/default', 'compared', '10.200.2.1', 'no client'],
      ['b2y_anna/default', 'compared', '10.201.1.1', 'Default'],
    ],
  );
  // every dig carries the profile's ECS as +subnet=<ip>/32
  const subnets = new Set(
    digCalls(calls).map((c) => c.argv.find((a) => a.startsWith('+subnet='))),
  );
  assert.deepEqual([...subnets].sort(), [
    '+subnet=10.200.1.1/32',
    '+subnet=10.200.1.2/32',
    '+subnet=10.200.2.1/32',
    '+subnet=10.201.1.1/32',
  ]);
  // argv shape: dig @127.0.0.1 -p 53 +subnet=… qname A
  const d = digCalls(calls)[0];
  assert.equal(d.argv.at(-1), 'A');
  assert.ok(d.argv.includes('@127.0.0.1'));
  assert.ok(d.argv.includes('-p'));
  assert.ok(d.argv.includes('53'));
});

void test('stride sampling: cap picks a deterministic spread', async () => {
  const names = Array.from(
    { length: 10 },
    (_, i) => `n${String(i).padStart(2, '0')}.example.com`,
  );
  const { calls, ctx } = cmpCtx({
    listFiles: { [LIST_URL]: `${names.join('\n')}\n` },
    lists: [{ category: 'ads', url: LIST_URL }],
  });
  const r = await compareBundle(ctx, { perList: 4 });
  assert.equal(r.lists[0]?.found, 10);
  assert.equal(r.lists[0]?.sampled, 4);
  // floor(i*10/4) → indexes 0, 2, 5, 7; 'example.com' is the preflight
  const base = new Set(
    digCalls(calls)
      .map((c) => c.argv.at(-2) ?? '')
      .filter((q) => q !== 'example.com' && !q.startsWith('nxdcmp.')),
  );
  assert.deepEqual([...base].sort(), [
    'n00.example.com',
    'n02.example.com',
    'n05.example.com',
    'n07.example.com',
  ]);
  // every sampled name was also probed as nxdcmp.<name> — 4 unique
  // qnames, each asked once per profile (16 calls total)
  const nxdcmp = digCalls(calls).filter((c) =>
    (c.argv.at(-2) ?? '').startsWith('nxdcmp.'),
  );
  assert.equal(new Set(nxdcmp.map((c) => c.argv.at(-2))).size, 4);
  assert.equal(nxdcmp.length, 4 * 4);
});

void test('perList above the list size samples every name', async () => {
  const { ctx } = cmpCtx({
    listFiles: { [LIST_URL]: 'a.example.com\nb.example.com\n' },
    lists: [{ category: 'ads', url: LIST_URL }],
  });
  const r = await compareBundle(ctx, { perList: 150 });
  assert.equal(r.lists[0]?.sampled, 2);
  assert.equal(r.counts.names, 2);
});

void test('a missing list file is counted and skipped', async () => {
  const { ctx } = cmpCtx({
    adlist: `${ad(1, LIST_URL, 1)}\n${ad(2, TIF_URL, 1)}\n`,
    listFiles: { [LIST_URL]: 'a.example.com\n' },
    lists: [
      { category: 'ads', url: LIST_URL },
      { category: 'threat', url: TIF_URL },
    ],
  });
  const r = await compareBundle(ctx, { perList: 10 });
  assert.deepEqual(r.lists[1], {
    category: 'threat',
    found: 0,
    missing: true,
    sampled: 0,
    url: TIF_URL,
  });
  assert.equal(r.counts.listNames, 1);
});

void test('name set: nxdcmp probes, dedup across lists, own names', async () => {
  const { calls, ctx } = cmpCtx({
    adlist: `${ad(1, LIST_URL, 1)}\n${ad(2, TIF_URL, 1)}\n`,
    domainlist: `${dl(1, 1, 'own.example.com', 1, 'own')}\n`,
    domainlistLinks: `${lk(1, 1, 'Default')}\n`,
    listFiles: {
      [LIST_URL]: 'shared.example.com\nlist-only.example.com\n',
      [TIF_URL]: 'shared.example.com\n',
    },
    lists: [
      { category: 'ads', url: LIST_URL },
      { category: 'threat', url: TIF_URL },
    ],
    own: [
      {
        action: 'deny',
        comment: 'own',
        kind: 'exact',
        level: 'service',
        name: 'own.example.com',
        target: '',
      },
    ],
  });
  const r = await compareBundle(ctx, { perList: 10 });
  assert.equal(r.counts.names, 3); // shared, list-only, own — deduped
  assert.equal(r.counts.listNames, 2);
  assert.equal(r.counts.ownNames, 1);
  assert.equal(r.drift.total, 0);
  const qnames = new Set(
    digCalls(calls)
      .map((c) => c.argv.at(-2) ?? '')
      .filter((q) => q !== 'example.com'),
  );
  assert.deepEqual([...qnames].sort(), [
    'list-only.example.com',
    'nxdcmp.list-only.example.com',
    'nxdcmp.own.example.com',
    'nxdcmp.shared.example.com',
    'own.example.com',
    'shared.example.com',
  ]);
});

void test('verdict buckets: blocked/allowed/empty/NXDOMAIN/error', async () => {
  const names = [
    'blk.example.com',
    'allow.example.com',
    'nx.example.com',
    'formerr.example.com',
    'servfail.example.com',
    'fail.example.com',
    'ip.example.com',
  ];
  const { ctx } = cmpCtx({
    dig: (q) => {
      switch (q) {
        case 'blk.example.com':
          return 'blocked';
        case 'allow.example.com':
          return { a: ['192.0.2.1'] };
        case 'nx.example.com':
          return { status: 'NXDOMAIN' };
        case 'formerr.example.com':
          return { status: 'FORMERR' };
        case 'servfail.example.com':
          return { status: 'SERVFAIL' };
        case 'fail.example.com':
          return { code: 9, stderr: 'connection refused\n' };
        default:
          return 'allowed';
      }
    },
    listFiles: { [LIST_URL]: `${names.join('\n')}\n` },
    lists: [{ category: 'ads', url: LIST_URL }],
  });
  const r = await compareBundle(ctx, { perList: 150 });
  // empty blocklist → every CDB verdict is allowed. The nxdcmp.
  // variants of the error names hit the default 'allowed' answer.
  assert.equal(r.counts.pairs, 7 * 2 * 4);
  assert.equal(r.counts.blocked, 0);
  assert.equal(r.counts.allowed, 40);
  assert.equal(r.counts.differ, 4); // blk.example.com only, pihole blocked
  assert.equal(r.counts.errors, 12); // 3 error names × 4 profiles
  assert.equal(r.errors.length, 12); // under the 50-example cap
  const details = r.errors.map((e) => e.detail);
  assert.ok(details.includes('FORMERR'));
  assert.ok(details.includes('SERVFAIL'));
  assert.ok(details.includes('exit 9'));
  // the one systematic differ: pihole blocked, cdb allowed, no match
  assert.deepEqual(r.differs[0], {
    cdb: 'allowed',
    cdbDetail: 'no match',
    pihole: 'blocked',
    profile: 'a1x_liisa/default',
    qname: 'blk.example.com',
  });
});

void test('differ records carry both verdicts and the CDB detail', async () => {
  const own: OwnDomainRow[] = [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'ownallow.example.com',
      target: '',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'owndeny.example.com',
      target: '',
    },
  ];
  const { ctx } = cmpCtx({
    // mirror the store rows so drift stays 0: service rows come from
    // non-own group links
    adlist: `${ad(1, LIST_URL, 1)}\n`,
    blocklist: [blkEntry('cat.example.com', ADS, 0)],
    dig: (q) => {
      if (q === 'owndeny.example.com') {
        return 'blocked'; // agrees with the CDB own-deny
      }
      return 'allowed';
    },
    domainlist: `${dl(1, 0, 'ownallow.example.com', 1, 'own')}\n${dl(2, 1, 'owndeny.example.com', 1, 'own')}\n`,
    domainlistLinks: `${lk(1, 1, 'Default')}\n${lk(2, 1, 'Default')}\n`,
    listFiles: { [LIST_URL]: 'cat.example.com\n' },
    lists: [{ category: 'ads', url: LIST_URL }],
    own,
  });
  const r = await compareBundle(ctx, { perList: 150 });
  assert.equal(r.drift.total, 0);
  // 3 names × 2 probes × 4 profiles: cat differs (pihole allowed, cdb
  // blocked), owndeny agrees blocked, everything else agrees allowed
  assert.equal(r.counts.pairs, 24);
  assert.equal(r.counts.blocked, 4);
  assert.equal(r.counts.allowed, 16);
  assert.equal(r.counts.differ, 4);
  const byQ = new Map(r.differs.map((d) => [`${d.profile}|${d.qname}`, d]));
  const cat = byQ.get('a1x_liisa/default|cat.example.com');
  assert.ok(cat !== undefined);
  assert.equal(cat.pihole, 'allowed');
  assert.equal(cat.cdb, 'blocked');
  assert.equal(cat.cdbDetail, 'cats ads');
  // the exact-only own deny does not reach the nxdcmp probe — both
  // sides allow it, so it is not a differ
  assert.equal(byQ.has('a1x_liisa/default|nxdcmp.owndeny.example.com'), false);
});

void test('own allow detail appears when it decides the differ', async () => {
  const own: OwnDomainRow[] = [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'ownallow.example.com',
      target: '',
    },
  ];
  const { ctx } = cmpCtx({
    blocklist: [blkEntry('ownallow.example.com', ADS, ADS)],
    dig: (q) => (q === 'ownallow.example.com' ? 'blocked' : 'allowed'),
    domainlist: `${dl(1, 0, 'ownallow.example.com', 1, 'own')}\n`,
    domainlistLinks: `${lk(1, 1, 'Default')}\n`,
    own,
  });
  const r = await compareBundle(ctx, { perList: 150 });
  const d = r.differs.find(
    (x) =>
      x.profile === 'a1x_liisa/default' && x.qname === 'ownallow.example.com',
  );
  assert.ok(d !== undefined);
  assert.equal(d.pihole, 'blocked');
  assert.equal(d.cdb, 'allowed');
  // the firing own-allow rule and the matched category both show
  assert.equal(d.cdbDetail, 'allow ownallow.example.com, cats ads');
});

void test('missing users.cdb record and refused profiles are skipped', async () => {
  const { ctx } = cmpCtx({});
  // bundle built for the 4 fixture profiles; the reseeded store adds
  // a ghost (valid, no record) and a refused (bad ECS) profile
  const ghost: ProfileRow = {
    acct: 'a1x',
    dl: 'd9',
    ecs: '10.200.3.1/32',
    path: '/p9',
    profile: 'default',
    sni: 's9.example.com',
    statsOff: false,
    user: 'a1x_ghost',
  };
  const refused: ProfileRow = {
    acct: 'a1x',
    dl: 'd8',
    ecs: '192.168.9.9/32',
    path: '/p8',
    profile: 'vpn',
    sni: 's8.example.com',
    statsOff: false,
    user: 'a1x_liisa',
  };
  seedStore(
    ctx,
    fixtureRows({
      profiles: [...fixtureRows().profiles, ghost, refused],
    }),
  );
  const r = await compareBundle(ctx, { perList: 10 });
  assert.equal(r.counts.profiles, 4);
  assert.equal(r.counts.missingRecords, 1);
  assert.equal(r.counts.refused, 1);
  assert.deepEqual(
    r.profiles.map((p) => p.status),
    [
      'compared',
      'compared',
      'compared',
      'compared',
      'missing-record',
      'refused',
    ],
  );
  assert.equal(r.profiles[4]?.label, 'a1x_ghost/default');
  assert.equal(r.profiles[5]?.label, 'a1x_liisa/vpn');
});

void test('a missing store is not-found', async () => {
  const { ctx } = makeCtx();
  await assert.rejects(compareBundle(ctx, { perList: 10 }), (err) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    return true;
  });
});

void test('dead Pi-hole: the preflight aborts after one dig', async () => {
  const { calls, ctx } = cmpCtx({
    dig: () => ({ code: 9, stderr: 'connection refused\n' }),
    listFiles: { [LIST_URL]: 'a.example.com\n' },
    lists: [{ category: 'ads', url: LIST_URL }],
  });
  await assert.rejects(
    compareBundle(ctx, { perList: 10 }),
    /pi-hole not answering/,
  );
  assert.equal(digCalls(calls).length, 1);
});

void test('drift: lists url-set diffs in both directions + notInCatalog', async () => {
  const { ctx } = cmpCtx({
    adlist: `${ad(1, LIST_URL, 1)}\n${ad(2, PRO_URL, 1)}\n${ad(3, 'https://evil.example.com/x.txt', 1)}\n`,
    lists: [
      { category: 'ads', url: LIST_URL },
      { category: 'threat', url: TIF_URL }, // store-only
    ],
  });
  const r = await compareBundle(ctx, { perList: 10 });
  assert.equal(r.drift.lists, 3);
  assert.equal(r.drift.own, 0);
  assert.equal(r.drift.skipped, 0);
  assert.equal(r.drift.total, 3);
  assert.deepEqual(r.drift.examples, [
    `drift lists store-only ${TIF_URL}`,
    `drift lists pihole-only ${PRO_URL}`,
    'drift lists not-in-catalog https://evil.example.com/x.txt',
  ]);
});

void test('drift: own-row diffs, skipped classes; disabled/ungrouped excluded', async () => {
  const { ctx } = cmpCtx({
    domainlist: [
      dl(1, 0, 'pi-only.example.com', 1, 'own'), // pihole-only service allow
      dl(2, 2, '(\\.|^)canon\\.example$', 1, 'own'), // canonical regex → row
      dl(3, 2, '^bad$', 1, 'own'), // noncanonical → skipped
      dl(4, 9, 'badtype.example.com', 1, 'x'), // invalid type → skipped
      dl(5, 0, 'disabled.example.com', 0, 'own'), // disabled → not drift
      dl(6, 0, 'ungrouped.example.com', 1, 'own'), // no links → not drift
    ].join('\n'),
    domainlistLinks: [
      lk(1, 1, 'Default'),
      lk(2, 1, 'Default'),
      lk(3, 1, 'Default'),
      lk(4, 1, 'Default'),
    ].join('\n'),
    own: [
      {
        action: 'deny',
        comment: 'own',
        kind: 'exact',
        level: 'service',
        name: 'store-only.example.com',
        target: '',
      },
      // mirrors dl(2): service allow regex canon.example — wait type 2
      // is allow/regex → service row kind regex name canon.example
      {
        action: 'allow',
        comment: 'own',
        kind: 'regex',
        level: 'service',
        name: 'canon.example',
        target: '',
      },
    ],
  });
  const r = await compareBundle(ctx, { perList: 10 });
  // store-only deny + pihole-only allow + the mirrored regex cancels
  assert.equal(r.drift.own, 2);
  assert.equal(r.drift.skipped, 2); // noncanonical + invalid
  assert.equal(r.drift.lists, 0);
  assert.equal(r.drift.total, 4);
  assert.deepEqual(r.drift.examples, [
    'drift own store-only service  store-only.example.com exact deny',
    'drift own pihole-only service  pi-only.example.com exact allow',
    'drift own noncanonical 1',
    'drift own invalid 1',
  ]);
});
