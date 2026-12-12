// Tests for core/users/users-cdb.ts — the store → users.cdb mapping:
// profile fields (category set, limits, debug, statsOff), the
// own-domain merge semantics (user/account rows hit every profile of
// their target, parent-level allows only default/ads, allow beats
// deny), the lowercase-sni + u-alias key coverage (the path column
// stopped keying records at roadmap 4f).
// Byte 3 of the record stays reserved-zero since C2-2.

import type { DatabaseSync } from 'node:sqlite';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  decodeCategoryMask,
  decodeUserRecord,
  type OwnDomainRule,
} from '../../../core/cdb/records.ts';
import { openStore } from '../../../core/store/db.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
  type OwnDomainRow,
} from '../../../core/store/tables/own-domains.ts';
import { buildUsersCdbEntries } from '../../../core/users/users-cdb.ts';
import { fixtureCtx } from '../../helpers.ts';

const ownRow = (
  level: OwnDomainRow['level'],
  key: { acct: string; profile?: string; user?: string },
  over: Partial<OwnDomainRow> = {},
): OwnDomainRow => ({
  acct: key.acct,
  action: 'allow',
  comment: '',
  kind: 'exact',
  level,
  name: 'example.com',
  profile: key.profile ?? '',
  user: key.user ?? '',
  ...over,
});

const withOwnRows = (
  ctx: ServerContext,
  rows: OwnDomainRow[],
  fn: (db: DatabaseSync) => void,
): void => {
  const db = openStore(ctx.dataDb);
  try {
    for (const r of rows) {
      insertOwnDomainRow(db, r);
    }
    fn(db);
  } finally {
    db.close();
  }
};

// decoded records keyed by lookup key (lowercase sni or u/ alias)
const collect = (
  ctx: ServerContext,
  globalAllow: readonly OwnDomainRule[] = [],
) => {
  const db = openStore(ctx.dataDb);
  try {
    const { entries } = buildUsersCdbEntries(db, globalAllow);
    return new Map(
      entries.map((e) => [
        Buffer.from(e.key).toString('utf8'),
        decodeUserRecord(e.value),
      ]),
    );
  } finally {
    db.close();
  }
};

const must = <T>(v: T | undefined): T => {
  assert.ok(v);
  return v;
};

void test('each profile lands under its SNI and the u/ alias', () => {
  const { ctx } = fixtureCtx();
  const got = collect(ctx);
  assert.equal(got.size, 8); // 4 profiles × sni + u/ keys
  const p1 = must(got.get('aaaaaaaaaaaaaaaa.example.com'));
  assert.equal(p1.user, 'liisa');
  assert.equal(p1.profile, 'default');
  assert.equal(p1.acct, 'a1x');
  // the stored path is no longer a credential — no /p* keys at all
  assert.equal(got.has('/p1'), false);
  // …and so does the BINDS alias — the same bytes, not a copy
  const alias = must(got.get('u/a1x/liisa/default'));
  assert.equal(alias.categories, p1.categories);
  assert.equal(must(got.get('u/a1x/liisa/kids')).profile, 'kids');
  assert.equal(must(got.get('u/a1x/matti/default')).statsOff, true);
  assert.equal(must(got.get('u/b2y/anna/default')).acct, 'b2y');
});

void test('the sni key is lowercased', () => {
  const { ctx } = fixtureCtx({
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'p-aaaaaaaaaaaaaaaa',
          profile: 'default',
          sni: 'AAAAAAAAAAAAAAAA.Example.COM',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    },
  });
  const got = collect(ctx);
  assert.equal(got.has('aaaaaaaaaaaaaaaa.example.com'), true);
  assert.equal(got.has('AAAAAAAAAAAAAAAA.Example.COM'), false);
});

void test('record fields: categories, limits, debug, stats, threats', () => {
  const { ctx } = fixtureCtx();
  const got = collect(ctx);
  const liisa = must(got.get('aaaaaaaaaaaaaaaa.example.com'));
  assert.equal(liisa.profile, 'default');
  assert.deepEqual(decodeCategoryMask(liisa.categories).sort(), [
    'ads',
    'threat',
  ]);
  assert.equal(liisa.userLimit, 100); // a1x/liisa = 100
  assert.equal(liisa.accountLimit, 500); // @a1x = 500
  assert.equal(liisa.debugUntil, 1893456000); // debug.lua row
  assert.equal(liisa.statsOff, false);
  assert.equal(liisa.threatlogOff, false);
  const kids = must(got.get('bbbbbbbbbbbbbbbb.example.com'));
  assert.equal(kids.profile, 'kids');
  assert.equal(kids.categories, 0xff); // kids blocks all 8 categories
  const matti = must(got.get('cccccccccccccccc.example.com'));
  assert.equal(matti.statsOff, true); // the stats=false row
  assert.equal(matti.threatlogOff, true);
  assert.equal(matti.userLimit, 0); // no a1x/matti limit row
  const anna = must(got.get('dddddddddddddddd.example.com'));
  assert.equal(anna.accountLimit, 0); // no @b2y limit row
});

const rulesOf = (ctx: ServerContext, key: string): OwnDomainRule[] =>
  collect(ctx).get(key)?.ownRules ?? [];

void test('user denies hit every profile; profile rows hit their own', () => {
  const { ctx } = fixtureCtx();
  withOwnRows(
    ctx,
    [
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          action: 'deny',
          name: 'svc.example.com',
        },
      ),
      ownRow(
        'profile',
        { acct: 'a1x', profile: 'kids', user: 'liisa' },
        { name: 'kids.example.com' },
      ),
    ],
    () => {
      const kids = rulesOf(ctx, 'bbbbbbbbbbbbbbbb.example.com');
      assert.deepEqual(kids, [
        { action: 'allow', below: false, name: 'kids.example.com' },
        { action: 'deny', below: false, name: 'svc.example.com' },
      ]);
      // the profile-scoped rule does not leak into liisa's default
      assert.deepEqual(rulesOf(ctx, 'aaaaaaaaaaaaaaaa.example.com'), [
        { action: 'deny', below: false, name: 'svc.example.com' },
      ]);
    },
  );
});

void test('parent-level allows reach only default/ads; denies all', () => {
  const { ctx } = fixtureCtx();
  withOwnRows(
    ctx,
    [
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        { name: 'allowed.example.com' },
      ),
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          action: 'deny',
          name: 'denied.example.com',
        },
      ),
      ownRow('account', { acct: 'b2y' }, { name: 'acct.example.com' }),
    ],
    () => {
      // liisa/default (profile a1x, default): both rules
      assert.deepEqual(rulesOf(ctx, 'aaaaaaaaaaaaaaaa.example.com'), [
        { action: 'allow', below: false, name: 'allowed.example.com' },
        { action: 'deny', below: false, name: 'denied.example.com' },
      ]);
      // liisa/kids: deny inherited, allow is not
      assert.deepEqual(rulesOf(ctx, 'bbbbbbbbbbbbbbbb.example.com'), [
        { action: 'deny', below: false, name: 'denied.example.com' },
      ]);
      // anna belongs to b2y: the account allow reaches her default
      assert.deepEqual(rulesOf(ctx, 'dddddddddddddddd.example.com'), [
        { action: 'allow', below: false, name: 'acct.example.com' },
      ]);
      // matti sees neither a1x/liisa's nor b2y's rows
      assert.deepEqual(rulesOf(ctx, 'cccccccccccccccc.example.com'), []);
    },
  );
});

void test('regex kind maps to below; allow beats deny on name+kind', () => {
  const { ctx } = fixtureCtx();
  withOwnRows(
    ctx,
    [
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          action: 'deny',
          kind: 'regex',
          name: 'both.example.com',
        },
      ),
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          kind: 'regex',
          name: 'both.example.com',
        },
      ), // allow on the same name+kind wins
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          action: 'deny',
          kind: 'regex',
          name: 'wild.example.com',
        },
      ),
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        { name: 'wild.example.com' },
      ), // different
      // kind — a separate rule, not a merge
    ],
    () => {
      assert.deepEqual(rulesOf(ctx, 'aaaaaaaaaaaaaaaa.example.com'), [
        { action: 'allow', below: true, name: 'both.example.com' },
        { action: 'allow', below: false, name: 'wild.example.com' },
        { action: 'deny', below: true, name: 'wild.example.com' },
      ]);
    },
  );
});

void test('globalAllow lands in every profile, kids included', () => {
  const { ctx } = fixtureCtx();
  const globalAllow: OwnDomainRule[] = [
    { action: 'allow', below: true, name: 'nxd.fi' },
  ];
  const got = collect(ctx, globalAllow);
  for (const key of [
    'aaaaaaaaaaaaaaaa.example.com',
    'bbbbbbbbbbbbbbbb.example.com', // kids — account/user allows never reach it
    'cccccccccccccccc.example.com',
    'dddddddddddddddd.example.com',
  ]) {
    assert.deepEqual(must(got.get(key)).ownRules, [
      { action: 'allow', below: true, name: 'nxd.fi' },
    ]);
  }
});

void test('a global allow beats a store deny on the same name+kind', () => {
  const { ctx } = fixtureCtx();
  withOwnRows(
    ctx,
    [
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        {
          action: 'deny',
          kind: 'regex',
          name: 'nxd.fi',
        },
      ),
    ],
    () => {
      const got = collect(ctx, [
        { action: 'allow', below: true, name: 'nxd.fi' },
      ]);
      assert.deepEqual(must(got.get('aaaaaaaaaaaaaaaa.example.com')).ownRules, [
        { action: 'allow', below: true, name: 'nxd.fi' },
      ]);
    },
  );
});

void test('no globalAllow yields the same records as before', () => {
  const { ctx } = fixtureCtx();
  withOwnRows(
    ctx,
    [
      ownRow(
        'user',
        { acct: 'a1x', user: 'liisa' },
        { name: 'allowed.example.com' },
      ),
    ],
    () => {
      assert.deepEqual(collect(ctx), collect(ctx, []));
    },
  );
});

void test('a stale service-level row never reaches users.cdb', () => {
  const { ctx } = fixtureCtx();
  const db = openStore(ctx.dataDb);
  try {
    // a row left over from before the 'service' level was removed —
    // 'service' is outside OwnDomainLevel now, so it goes in raw
    db.prepare(
      'INSERT INTO own_domains (level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('service', '_', '', '', 'stale.example.com', 'exact', 'deny', '');
    db.prepare(
      'INSERT INTO own_domains (level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      'service',
      'a1x',
      'liisa',
      '',
      'stale-user.example.com',
      'exact',
      'deny',
      '',
    );
    assert.equal(listOwnDomainRows(db).length, 2);
  } finally {
    db.close();
  }
  // ruleApplies' default: false — no profile's ownRules carry it
  for (const key of [
    'aaaaaaaaaaaaaaaa.example.com',
    'bbbbbbbbbbbbbbbb.example.com',
    'cccccccccccccccc.example.com',
    'dddddddddddddddd.example.com',
  ]) {
    assert.deepEqual(rulesOf(ctx, key), []);
  }
});

void test('an sni/u-alias key collision keeps the first record', () => {
  const { ctx } = fixtureCtx({
    // two profiles sharing the same SNI — first-in-seq wins; the path
    // column keys nothing any more (roadmap 4f) so /same collides
    // nowhere
    rows: {
      profiles: [
        {
          acct: 'a1x',
          dl: 'p-aaaaaaaaaaaaaaaa',
          profile: 'default',
          sni: 'same.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
        {
          acct: 'b2y',
          dl: 'p-dddddddddddddddd',
          profile: 'default',
          sni: 'same.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'anna',
        },
      ],
    },
  });
  const got = collect(ctx);
  assert.equal(got.get('same.example.com')?.user, 'liisa');
  assert.equal(got.has('/same'), false);
  assert.equal(got.size, 3); // the shared sni once + 2 u/ keys
});
