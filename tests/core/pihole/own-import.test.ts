// Tests for core/pihole/own-import.ts — the gravity.db → own_domains
// classification: own-group links emit own rows per level/target,
// non-own links flatten to one service row, action/kind always come
// from domainlist.type, and every skip/anomaly category is counted.
// The pihole-FTL queries are faked; the store is the fixture seed.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readOwnImport } from '../../../core/pihole/own-import.ts';
import { bin, FIXTURE, makeCtx, makeRunner, seedStore } from '../../helpers.ts';

const PIHOL = bin.piholeFtl;
const F = '\x1f'; // the importer's char(31) field separator

// the wire format: each row is hex(char(31)-joined fields) — the
// sqlite3 CLI prints control chars as caret text, so the queries wrap
// every row in hex() and the importer decodes each output line
const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};

// domainlist row → id, type, domain, enabled, comment
const dl = (
  id: number,
  type: number,
  domain: string,
  enabled: number,
  comment: string,
): string => hex(`${id}${F}${type}${F}${domain}${F}${enabled}${F}${comment}`);

// domainlist_by_group row → domainlist_id, group_id, group name
const lk = (dlId: number, gid: number, name: string): string =>
  hex(`${dlId}${F}${gid}${F}${name}`);

// A runner answering the two import queries: anything mentioning
// domainlist_by_group is the links query, FROM domainlist the rows one.
const importRunner = (list: string, links: string) => {
  return makeRunner({
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('domainlist_by_group')) {
        return { stdout: links };
      }
      if (sql.includes('FROM domainlist')) {
        return { stdout: list };
      }
      return { stdout: '' };
    },
  });
};

void test('maps own groups to levels; admin rules flatten to service', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const list = [
    // own rule in two own groups + Default → two own rows + service row
    dl(1, 0, 'cli.example.com', 1, 'own'),
    // pure admin rule in three non-own groups → one service row, reason kept
    dl(2, 1, 'deny.example.com', 1, 'admin reason here'),
    // allow-regex inside a DENY-letter group → mismatch note, type wins
    dl(3, 2, '(\\.|^)ads\\.example$', 1, 'own'),
    // admin-reason rule inside two own groups → own rows + foreign note
    dl(4, 1, 'shared.example.com', 1, 'shared rule'),
    // no links at all → ungrouped skip
    dl(5, 0, 'orphan.example.com', 1, 'own'),
    // enabled = 0 → disabled skip
    dl(6, 0, 'disabled.example.com', 0, 'own'),
    // invalid domain → invalid skip
    dl(7, 0, 'BAD_DOMAIN!', 1, 'x'),
    // regex outside the canonical shape → noncanonical skip
    dl(8, 2, '^ads\\.example$', 1, 'own'),
    // own groups whose targets are not in the store → unknown notes
    dl(9, 0, 'ghost.example.com', 1, 'own'),
    // comment 'own' but only a non-own link → own-comment note + service
    dl(10, 1, 'default-only.example.com', 1, 'own'),
  ].join('\n');
  const links = [
    lk(1, 11, 'p_a1x_liisa_kids'),
    lk(1, 12, 'ua_a1x_liisa'),
    lk(1, 0, ''), // group_id 0 with no group row → 'Default'
    lk(2, 1, 'Default'),
    lk(2, 2, 'ads'),
    lk(2, 3, 'kids'),
    lk(3, 13, 'ud_a1x_matti'),
    lk(4, 14, 'p_a1x_liisa_default'),
    lk(4, 15, 'p_b2y_anna_default'),
    lk(6, 11, 'p_a1x_liisa_kids'),
    lk(7, 1, 'Default'),
    lk(8, 1, 'Default'),
    lk(9, 16, 'ua_ghost_user'),
    lk(9, 17, 'p_ghost_user_vpn'),
    lk(10, 1, 'Default'),
  ].join('\n');
  const { runner } = importRunner(`${list}\n`, `${links}\n`);
  ctx.runner = runner;
  const r = await readOwnImport(ctx);
  assert.deepEqual(r.rows, [
    {
      action: 'deny',
      comment: 'shared rule',
      kind: 'exact',
      level: 'profile',
      name: 'shared.example.com',
      target: 'a1x_liisa/default',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'cli.example.com',
      target: 'a1x_liisa/kids',
    },
    {
      action: 'deny',
      comment: 'shared rule',
      kind: 'exact',
      level: 'profile',
      name: 'shared.example.com',
      target: 'b2y_anna/default',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'ghost.example.com',
      target: 'ghost_user/vpn',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'cli.example.com',
      target: '',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'service',
      name: 'default-only.example.com',
      target: '',
    },
    {
      action: 'deny',
      comment: 'admin reason here',
      kind: 'exact',
      level: 'service',
      name: 'deny.example.com',
      target: '',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'cli.example.com',
      target: 'a1x_liisa',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'regex',
      level: 'user',
      name: 'ads.example',
      target: 'a1x_matti',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'ghost.example.com',
      target: 'ghost_user',
    },
  ]);
  // the service detail carries each rule's current Pi-hole groups
  assert.deepEqual(r.service, [
    {
      action: 'allow',
      comment: 'own',
      groups: ['Default', 'p_a1x_liisa_kids', 'ua_a1x_liisa'],
      kind: 'exact',
      level: 'service',
      name: 'cli.example.com',
      target: '',
    },
    {
      action: 'deny',
      comment: 'own',
      groups: ['Default'],
      kind: 'exact',
      level: 'service',
      name: 'default-only.example.com',
      target: '',
    },
    {
      action: 'deny',
      comment: 'admin reason here',
      groups: ['Default', 'ads', 'kids'],
      kind: 'exact',
      level: 'service',
      name: 'deny.example.com',
      target: '',
    },
  ]);
  assert.deepEqual(r.skipped, {
    disabled: 1,
    invalid: 1,
    noncanonical: 1,
    ungrouped: 1,
  });
  assert.deepEqual(r.notes, {
    foreignComment: 1,
    mismatch: 1,
    ownComment: 1,
    unknownTarget: 2,
  });
});

void test('a missing store skips the unknown-target check', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  // no seedStore — the dry run must not create the database
  const list = dl(1, 0, 'ghost.example.com', 1, 'own');
  const links = lk(1, 11, 'ua_ghost_user');
  const { runner } = importRunner(`${list}\n`, `${links}\n`);
  ctx.runner = runner;
  const r = await readOwnImport(ctx);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0]?.target, 'ghost_user');
  assert.equal(r.notes.unknownTarget, 0);
});

void test('a failing gravity query propagates like a failed own_db', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const { runner } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'unable to open database\n' }),
  });
  ctx.runner = runner;
  await assert.rejects(readOwnImport(ctx), /exited with code 1/);
});
