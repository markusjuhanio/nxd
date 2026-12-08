// Data tests for core/users/lifecycle.ts — the typed contract the API
// will call: returned values and NxdError.kind per failure class.
// Command-level (stdout/exit-code) coverage lives in
// tests/commands/users/.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { decodeUserRecord } from '../../../core/cdb/records.ts';
import { errorText, NxdError } from '../../../core/runtime/errors.ts';
import { openStore, readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import { listProfileRows } from '../../../core/store/tables/users.ts';
import {
  addUser,
  deleteUser,
  setUserStats,
  setUserThreatlog,
} from '../../../core/users/lifecycle.ts';
import { buildUsersCdbEntries } from '../../../core/users/users-cdb.ts';
import {
  doh200,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  LIFE_PROFILES,
  lifeRunner,
  noSleep,
  ownRows,
  seedStore,
} from '../../helpers.ts';

const kind = async (
  fn: () => Promise<unknown>,
): Promise<{ kind: string; message: string }> => {
  try {
    await fn();
  } catch (err) {
    assert.ok(
      err instanceof NxdError,
      `expected NxdError, got ${errorText(err)}`,
    );
    return { kind: err.kind, message: err.message };
  }
  assert.fail('expected a throw');
};

void test('setUserStats audit line', async () => {
  const { ctx } = fixtureCtx();
  await setUserStats(ctx, 'a1x', 'matti', 'off');
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / set-stats a1x\/matti off\n$/);
});

void test('addUser returns {added, limit, user}', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.dohProbe = doh200;
  ctx.dependencies.runner = lifeRunner().runner;
  ctx.dependencies.sleep = noSleep;
  const res = await addUser(ctx, 'a1x', 'newbie', '75');
  assert.equal(res.user, 'a1x/newbie');
  assert.equal(res.limit, '75');
  // default first, then none — one AddedProfile each
  assert.deepEqual(
    res.added.map((p) => p.profile),
    ['default', 'none'],
  );
  const def = res.added[0];
  assert.equal(def.user, 'newbie');
  assert.equal(def.acct, 'a1x');
  assert.match(def.sniHost, /^[0-9a-f]{16}\.example\.com$/);
  const db = openStore(ctx.dataDb);
  try {
    const rows = listProfileRows(db, 'a1x', 'newbie');
    assert.deepEqual(rows.map((p) => p.profile).sort(), ['default', 'none']);
    assert.ok(rows.every((p) => !p.statsOff && p.threatlogOff));
    // the none record carries an empty category mask — it filters
    // no blocklist categories (PROFILE_CATEGORY_SETS has no 'none')
    const { entries } = buildUsersCdbEntries(db);
    const noneRec = entries
      .map((e) => decodeUserRecord(e.value))
      .find(
        (r) => r.acct === 'a1x' && r.user === 'newbie' && r.profile === 'none',
      );
    assert.ok(noneRec);
    assert.equal(noneRec.categories, 0);
  } finally {
    db.close();
  }
  // qps '0' → no limit write, null in the result
  const res2 = await addUser(ctx, 'a1x', 'quiet', '0');
  assert.equal(res2.limit, null);
});

void test('addUser NxdError kinds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  assert.deepEqual(await kind(() => addUser(ctx, 'a1x', 'Bad_Name', '')), {
    kind: 'invalid',
    message: 'name: a-z and 0-9, start with a letter, max 16 chars',
  });
  assert.deepEqual(await kind(() => addUser(ctx, 'a1x', 'ok', 'x')), {
    kind: 'invalid',
    message: 'limit must be a number',
  });
  assert.deepEqual(await kind(() => addUser(ctx, 'ghost', 'x', '')), {
    kind: 'not-found',
    message: 'unknown account: ghost',
  });
  assert.deepEqual(await kind(() => addUser(ctx, 'a1x', 'liisa', '')), {
    kind: 'conflict',
    message: 'user already exists: a1x/liisa',
  });
  // user quota: b2y has 1 user (anna); cap at 1 → limit (account quotas
  // live in the store since b2-2 — seed a tight row set)
  const tight = fixtureRows({
    accounts: [FIXTURE.accounts[0], { ...FIXTURE.accounts[1], maxUsers: '1' }],
  });
  const { ctx: ctx2 } = fixtureCtx();
  seedStore(ctx2, tight);
  ctx2.dependencies.runner = lifeRunner().runner;
  assert.deepEqual(await kind(() => addUser(ctx2, 'b2y', 'new', '')), {
    kind: 'limit',
    message: 'user limit reached for b2y (1/1)',
  });
  // profile quota counts BOTH new profiles: a1x has 3 (liisa
  // default+kids, matti default), cap 4 leaves room for one only →
  // the +2 pre-check fails before any row is written
  const tightP = fixtureRows({
    accounts: [
      { ...FIXTURE.accounts[0], maxProfiles: '4' },
      FIXTURE.accounts[1],
    ],
  });
  const { ctx: ctx3 } = fixtureCtx();
  seedStore(ctx3, tightP);
  ctx3.dependencies.runner = lifeRunner().runner;
  assert.deepEqual(await kind(() => addUser(ctx3, 'a1x', 'new', '')), {
    kind: 'limit',
    message: 'profile limit reached for a1x (3/4)',
  });
});

void test('addUser accepts "service" as a plain name', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.dohProbe = doh200;
  ctx.dependencies.runner = lifeRunner().runner;
  ctx.dependencies.sleep = noSleep;
  // the service own-domain level is gone — 'service' is a valid name
  const res = await addUser(ctx, 'a1x', 'service', '');
  assert.equal(res.user, 'a1x/service');
  assert.deepEqual(
    res.added.map((p) => p.profile),
    ['default', 'none'],
  );
  assert.equal(res.limit, null);
});

void test('deleteUser returns deleted/stopped and kinds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  // the last profile's delete transaction drops the user-level own
  // rows with the users row; a surviving user's rows stay
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'bad.example.com',
      profile: '',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'ok.example.com',
      profile: '',
      user: 'matti',
    },
  ]);
  const res = await deleteUser(ctx, 'a1x', 'liisa');
  assert.deepEqual(res.deleted, ['default', 'kids']);
  assert.equal(res.stopped, undefined);
  assert.deepEqual(
    readStore(ctx.dataDb, listOwnDomainRows)?.map((r) => `${r.acct}/${r.user}`),
    ['a1x/matti'],
  );
  // the command passes the pre-confirm (frozen) list — an explicit list
  // deletes exactly those profiles
  const { ctx: ctx3 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx3.dependencies.runner = lifeRunner().runner;
  const res3 = await deleteUser(ctx3, 'a1x', 'liisa', { profiles: ['kids'] });
  assert.deepEqual(res3.deleted, ['kids']);
  const db3 = openStore(ctx3.dataDb);
  try {
    assert.ok(
      listProfileRows(db3, 'a1x', 'liisa').some((p) => p.profile === 'default'),
    );
  } finally {
    db3.close();
  }
  assert.deepEqual(await kind(() => deleteUser(ctx, 'a1x', 'ghost')), {
    kind: 'not-found',
    message: 'user not found: a1x/ghost',
  });
  // a mid-loop profile failure returns {stopped} with the inner cause;
  // the surviving profile keeps the users row, so the user-level own
  // rows stay too
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx2.dependencies.runner = lifeRunner().runner;
  ownRows(ctx2, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'bad.example.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  const res2 = await deleteUser(ctx2, 'a1x', 'liisa', {
    profiles: ['default', 'gone'],
  });
  assert.deepEqual(res2.deleted, ['default']);
  assert.deepEqual(res2.stopped, {
    cause: 'profile not found: a1x/liisa/gone',
    profile: 'gone',
  });
  assert.deepEqual(
    readStore(ctx2.dataDb, listOwnDomainRows)?.map(
      (r) => `${r.acct}/${r.user}`,
    ),
    ['a1x/liisa'],
  );
});

void test('deleteUser refuses when any profile is conf-bound', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  // stage C1 — the BINDS guard runs before the first delete: one bound
  // profile anywhere refuses the whole user delete atomically
  writeFileSync(
    ctx.dnsdistConf,
    '{ "192.168.0.159/32", "u/a1x/liisa/kids" },\n',
  );
  assert.deepEqual(await kind(() => deleteUser(ctx, 'a1x', 'liisa')), {
    kind: 'conflict',
    message: 'profile a1x/liisa/kids is bound in dnsdist.conf',
  });
  // nothing was deleted — both profile rows survive
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(listProfileRows(db, 'a1x', 'liisa').length, 2);
  } finally {
    db.close();
  }
  // a user with no bound profile deletes normally
  const res = await deleteUser(ctx, 'a1x', 'matti');
  assert.deepEqual(res.deleted, ['default']);
});

void test('setUserStats kinds and store write', async () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(await kind(() => setUserStats(ctx, 'a1x', 'liisa', 'yes')), {
    kind: 'invalid',
    message: 'use on or off',
  });
  assert.deepEqual(await kind(() => setUserStats(ctx, 'a1x', 'ghost', 'on')), {
    kind: 'not-found',
    message: 'user not found: a1x/ghost',
  });
  // 'off' sets stats_off on every profile row
  await setUserStats(ctx, 'a1x', 'liisa', 'off');
  const db = openStore(ctx.dataDb);
  try {
    const rows = listProfileRows(db, 'a1x', 'liisa');
    assert.equal(rows.length, 2);
    assert.ok(rows.every((p) => p.statsOff));
    // 'on' clears the flag again; matti's stats=false row is untouched
    await setUserStats(ctx, 'a1x', 'liisa', 'on');
    assert.ok(listProfileRows(db, 'a1x', 'liisa').every((p) => !p.statsOff));
    assert.ok(listProfileRows(db, 'a1x', 'matti').every((p) => p.statsOff));
  } finally {
    db.close();
  }
});

void test('setUserThreatlog kinds, audit and per-user fan-out', async () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(
    await kind(() => setUserThreatlog(ctx, 'a1x', 'liisa', 'yes')),
    {
      kind: 'invalid',
      message: 'use on or off',
    },
  );
  assert.deepEqual(
    await kind(() => setUserThreatlog(ctx, 'a1x', 'ghost', 'on')),
    {
      kind: 'not-found',
      message: 'user not found: a1x/ghost',
    },
  );
  await setUserThreatlog(ctx, 'a1x', 'liisa', 'off');
  const db = openStore(ctx.dataDb);
  try {
    const rows = listProfileRows(db, 'a1x', 'liisa');
    assert.equal(rows.length, 2);
    assert.ok(rows.every((p) => p.threatlogOff));
    assert.ok(listProfileRows(db, 'b2y', 'anna').every((p) => !p.threatlogOff));
    await setUserThreatlog(ctx, 'a1x', 'liisa', 'on');
    assert.ok(
      listProfileRows(db, 'a1x', 'liisa').every((p) => !p.threatlogOff),
    );
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / set-threats a1x\/liisa off\n/);
});
