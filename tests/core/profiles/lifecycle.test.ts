// Data tests for core/profiles/lifecycle.ts — the typed contract the
// API will call: returned field shapes and NxdError.kind per failure
// class. Command-level (stdout/exit-code) coverage lives in
// tests/commands/users/.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  addProfile,
  deleteProfile,
  rotateDohPath,
  rotateDotName,
  rotateDownloadPath,
} from '../../../core/profiles/lifecycle.ts';
import { errText, NxdError } from '../../../core/runtime/errors.ts';
import { listOwnDomainRows, readStore } from '../../../core/store/db.ts';
import { storeProfiles } from '../../../core/users/users.ts';
import {
  doh200,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  LIFE_PROFILES,
  lifeRunner,
  noSleep,
  ownRows,
  parseAccountRows,
  seedAcmeCert,
  seedStore,
  X509_DATE,
} from '../../helpers.ts';

const kind = async (
  fn: () => Promise<unknown>,
): Promise<{ kind: string; message: string }> => {
  try {
    await fn();
  } catch (err) {
    assert.ok(
      err instanceof NxdError,
      `expected NxdError, got ${errText(err)}`,
    );
    return { kind: err.kind, message: err.message };
  }
  assert.fail('expected a throw');
};

const lifeCtx = (ctx: ServerContext) => {
  ctx.dohProbe = doh200;
  ctx.runner = lifeRunner().runner;
  ctx.sleep = noSleep;
  seedAcmeCert(ctx); // certEnddate reads a real PEM now
};

void test('addProfile returns the typed AddedProfile fields', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  const res = await addProfile(ctx, 'liisa', 'extra', '');
  assert.equal(res.user, 'a1x_liisa');
  assert.equal(res.profile, 'extra');
  assert.equal(res.acct, 'a1x');
  assert.match(res.dohPath, /^dns-[0-9a-f]{16}$/);
  assert.match(res.sniHost, /^[0-9a-f]{16}\.example\.com$/);
  assert.match(res.dlPath, /^p-[0-9a-f]{16}$/);
  assert.equal(res.httpCode, 200);
  assert.equal(res.dotResult, '192.0.2.1');
  assert.equal(res.domain, 'example.com');
});

void test('addProfile refuses a service-shadowing new user', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  // 'service' is the service-level own-domain target — a new user id
  // that is or ends with it is reserved like 'all' at profile level
  assert.deepEqual(
    await kind(() => addProfile(ctx, 'x_service', 'default', 'a1x')),
    {
      kind: 'invalid',
      message: '"service" is reserved (service-wide own domains)',
    },
  );
  // the profile level keeps working for an existing user named nothing
  // like it
  assert.equal((await addProfile(ctx, 'matti', 'extra', '')).profile, 'extra');
});

void test('addProfile NxdError kinds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  assert.deepEqual(await kind(() => addProfile(ctx, 'liisa', 'Bad', '')), {
    kind: 'invalid',
    message: 'use only a-z and 0-9 in names',
  });
  assert.deepEqual(await kind(() => addProfile(ctx, 'liisa', 'all', '')), {
    kind: 'invalid',
    message: '"all" is reserved (user-level own domains)',
  });
  assert.deepEqual(await kind(() => addProfile(ctx, 'liisa', 'kids', '')), {
    kind: 'conflict',
    message: 'profile kids already exists',
  });
  assert.deepEqual(
    await kind(() => addProfile(ctx, 'a1x_newbie', 'default', '')),
    {
      kind: 'invalid',
      message: 'new user: give the account as third argument',
    },
  );
  assert.deepEqual(
    await kind(() => addProfile(ctx, 'a1x_newbie', 'default', 'ghost')),
    { kind: 'not-found', message: 'unknown account: ghost' },
  );
  // profile quota: a1x has 3 rows; cap at 3 → limit (account quotas
  // live in the store since b2-2 — seed a tight row set)
  const tight = fixtureRows({
    accounts: parseAccountRows(
      FIXTURE.accountsLua.replace('max_profiles=20', 'max_profiles=3'),
    ),
  });
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedStore(ctx2, tight);
  lifeCtx(ctx2);
  assert.deepEqual(await kind(() => addProfile(ctx2, 'liisa', 'extra', '')), {
    kind: 'limit',
    message: 'profile limit reached for a1x (3/3)',
  });
});

void test('deleteProfile kinds and happy path', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  assert.deepEqual(await kind(() => deleteProfile(ctx, 'liisa', 'nope')), {
    kind: 'not-found',
    message: 'profile not found: a1x_liisa/nope',
  });
  assert.deepEqual(await kind(() => deleteProfile(ctx, 'liisa', 'Bad')), {
    kind: 'invalid',
    message: 'invalid name: Bad',
  });
  // the profile-level own-domain rows go with the profile; the
  // user-level rows survive (ownStoreDrop is level-scoped, C2-1)
  ownRows(ctx, [
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'bad.example.com',
      target: 'a1x_liisa/kids',
    },
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'ok.example.com',
      target: 'a1x_liisa',
    },
  ]);
  await deleteProfile(ctx, 'liisa', 'kids');
  const profiles = storeProfiles(ctx).map((p) => `${p.user}/${p.profile}`);
  assert.ok(!profiles.includes('a1x_liisa/kids'));
  assert.ok(profiles.includes('a1x_liisa/default'));
  assert.deepEqual(
    readStore(ctx.dataDb, listOwnDomainRows)?.map((r) => r.target),
    ['a1x_liisa'],
  );
});

void test('deleteProfile refuses a profile the conf binds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  // stage C1 — the BINDS guard: a `u/<user>/<profile>` alias in the
  // deployed dnsdist.conf makes the delete a conflict
  writeFileSync(
    ctx.dnsdistConf,
    '{ "192.168.0.159/32", "u/a1x_liisa/kids" },\n',
  );
  assert.deepEqual(await kind(() => deleteProfile(ctx, 'liisa', 'kids')), {
    kind: 'conflict',
    message: 'profile a1x_liisa/kids is bound in dnsdist.conf',
  });
  // a profile the conf does not bind deletes normally
  await deleteProfile(ctx, 'liisa', 'default');
  // and a missing conf (pre-deploy) refuses nothing
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx2);
  await deleteProfile(ctx2, 'liisa', 'kids');
});

void test('rotates: kinds and returned enddate', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  assert.deepEqual(await kind(() => rotateDohPath(ctx, 'liisa', 'nope')), {
    kind: 'not-found',
    message: 'profile not found: a1x_liisa/nope',
  });
  assert.deepEqual(await kind(() => rotateDotName(ctx, 'liisa', 'nope')), {
    kind: 'not-found',
    message: 'profile not found: a1x_liisa/nope',
  });
  assert.deepEqual(await kind(() => rotateDownloadPath(ctx, 'liisa', 'nope')), {
    kind: 'not-found',
    message: 'profile not found: a1x_liisa/nope',
  });
  // the re-rendering rotates return the cert enddate; rotate-dot-name
  // does not re-render (undefined)
  const r1 = await rotateDohPath(ctx, 'liisa', 'kids');
  assert.equal(r1.enddate, X509_DATE);
  const r3 = await rotateDownloadPath(ctx, 'liisa', 'kids');
  assert.equal(r3.enddate, X509_DATE);
  await rotateDotName(ctx, 'liisa', 'kids'); // void — success is no throw
});
