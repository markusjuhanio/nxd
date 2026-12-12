// Data tests for core/profiles/lifecycle.ts — the typed contract the
// API will call: returned field shapes and NxdError.kind per failure
// class. Command-level (stdout/exit-code) coverage lives in
// tests/commands/users/.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  addProfile,
  deleteProfile,
  rotateDownloadPath,
  rotateSni,
} from '../../../core/profiles/lifecycle.ts';
import { errorText, NxdError } from '../../../core/runtime/errors.ts';
import { readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import { readProfiles } from '../../../core/users/users.ts';
import {
  doh200,
  dotIps,
  FIXTURE,
  fixtureCtx,
  fixtureRows,
  LIFE_PROFILES,
  lifeRunner,
  noSleep,
  ownRows,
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
      `expected NxdError, got ${errorText(err)}`,
    );
    return { kind: err.kind, message: err.message };
  }
  assert.fail('expected a throw');
};

const lifeCtx = (ctx: ServerContext) => {
  ctx.dependencies.dohProbe = doh200;
  ctx.dependencies.dotQuery = dotIps(['192.0.2.1']);
  ctx.dependencies.runner = lifeRunner().runner;
  ctx.dependencies.sleep = noSleep;
  seedAcmeCert(ctx); // readCertificateEndDate reads a real PEM now
};

void test('addProfile returns the typed AddedProfile fields', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  const res = await addProfile(ctx, 'a1x', 'liisa', 'extra');
  assert.equal(res.user, 'liisa');
  assert.equal(res.profile, 'extra');
  assert.equal(res.acct, 'a1x');
  assert.match(res.sniHost, /^[0-9a-f]{16}\.example\.com$/);
  assert.match(res.dlPath, /^p-[0-9a-f]{16}$/);
  assert.equal(res.httpCode, 200);
  assert.equal(res.dotResult, '192.0.2.1');
  assert.equal(res.domain, 'example.com');
});

void test('addProfile accepts service-shadowing user ids', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  // 'service' is a plain user name again — the service
  // own-domain level is gone
  const res = await addProfile(ctx, 'a1x', 'service', 'default');
  assert.equal(res.user, 'service');
  assert.equal(res.acct, 'a1x');
  // the profile level keeps working for an existing user named nothing
  // like it
  assert.equal(
    (await addProfile(ctx, 'a1x', 'matti', 'extra')).profile,
    'extra',
  );
});

void test('addProfile NxdError kinds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  assert.deepEqual(await kind(() => addProfile(ctx, 'a1x', 'liisa', 'Bad')), {
    kind: 'invalid',
    message: 'use only a-z and 0-9 in names',
  });
  assert.deepEqual(await kind(() => addProfile(ctx, 'a1x', 'liisa', 'all')), {
    kind: 'invalid',
    message: '"all" is reserved (user-level own domains)',
  });
  assert.deepEqual(await kind(() => addProfile(ctx, 'a1x', 'liisa', 'none')), {
    kind: 'invalid',
    message: '"none" is reserved',
  });
  assert.deepEqual(await kind(() => addProfile(ctx, 'a1x', 'liisa', 'kids')), {
    kind: 'conflict',
    message: 'profile kids already exists',
  });
  assert.deepEqual(
    await kind(() => addProfile(ctx, 'ghost', 'newbie', 'default')),
    { kind: 'not-found', message: 'unknown account: ghost' },
  );
  // profile quota: a1x has 3 rows; cap at 3 → limit (account quotas
  // live in the store since b2-2 — seed a tight row set)
  const tight = fixtureRows({
    accounts: [
      { ...FIXTURE.accounts[0], maxProfiles: '3' },
      FIXTURE.accounts[1],
    ],
  });
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  seedStore(ctx2, tight);
  lifeCtx(ctx2);
  assert.deepEqual(
    await kind(() => addProfile(ctx2, 'a1x', 'liisa', 'extra')),
    {
      kind: 'limit',
      message: 'profile limit reached for a1x (3/3)',
    },
  );
});

void test('deleteProfile kinds and happy path', async () => {
  const { ctx } = fixtureCtx({
    rows: { profiles: LIFE_PROFILES },
    threats: {
      '2026-11-13':
        '10:00:00 a1x/liisa default default.example.com\n' +
        '10:00:01 a1x/liisa kids kids.example.com\n' +
        '10:00:02 a1x/matti default matti.example.com\n',
    },
  });
  lifeCtx(ctx);
  assert.deepEqual(
    await kind(() => deleteProfile(ctx, 'a1x', 'liisa', 'nope')),
    {
      kind: 'not-found',
      message: 'profile not found: a1x/liisa/nope',
    },
  );
  assert.deepEqual(
    await kind(() => deleteProfile(ctx, 'a1x', 'liisa', 'Bad')),
    {
      kind: 'invalid',
      message: 'invalid name: Bad',
    },
  );
  // the profile-level own-domain rows drop in the delete's own
  // transaction; the user-level rows survive while a second profile
  // keeps the users row alive
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'bad.example.com',
      profile: 'kids',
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
      user: 'liisa',
    },
  ]);
  await deleteProfile(ctx, 'a1x', 'liisa', 'kids');
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-13.log'), 'utf8'),
    '10:00:00 a1x/liisa default default.example.com\n' +
      '10:00:02 a1x/matti default matti.example.com\n',
  );
  const profiles = readProfiles(ctx).map(
    (p) => `${p.acct}/${p.user}/${p.profile}`,
  );
  assert.ok(!profiles.includes('a1x/liisa/kids'));
  assert.ok(profiles.includes('a1x/liisa/default'));
  assert.deepEqual(
    readStore(ctx.dataDb, listOwnDomainRows)?.map(
      (r) => `${r.level}:${r.acct}/${r.user}`,
    ),
    ['user:a1x/liisa'],
  );
  // deleting the last profile drops the users row and the user-level
  // own rows in the same transaction
  await deleteProfile(ctx, 'a1x', 'liisa', 'default');
  assert.equal(
    readFileSync(join(ctx.threatsDir, '2026-11-13.log'), 'utf8'),
    '10:00:02 a1x/matti default matti.example.com\n',
  );
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows), []);
});

void test('deleteProfile refuses a profile the conf binds', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  // stage C1 — the BINDS guard: a `u/<acct>/<user>/<profile>` alias in
  // the deployed dnsdist.conf makes the delete a conflict
  writeFileSync(
    ctx.dnsdistConf,
    '{ "192.168.0.159/32", "u/a1x/liisa/kids" },\n',
  );
  assert.deepEqual(
    await kind(() => deleteProfile(ctx, 'a1x', 'liisa', 'kids')),
    {
      kind: 'conflict',
      message: 'profile a1x/liisa/kids is bound in dnsdist.conf',
    },
  );
  // a profile the conf does not bind deletes normally
  await deleteProfile(ctx, 'a1x', 'liisa', 'default');
  // and a missing conf (pre-deploy) refuses nothing
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx2);
  await deleteProfile(ctx2, 'a1x', 'liisa', 'kids');
});

void test('rotates: kinds and returned certificateEndDate', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  lifeCtx(ctx);
  assert.deepEqual(await kind(() => rotateSni(ctx, 'a1x', 'liisa', 'nope')), {
    kind: 'not-found',
    message: 'profile not found: a1x/liisa/nope',
  });
  assert.deepEqual(
    await kind(() => rotateDownloadPath(ctx, 'a1x', 'liisa', 'nope')),
    {
      kind: 'not-found',
      message: 'profile not found: a1x/liisa/nope',
    },
  );
  // both rotates re-render the mobileconfig (the SNI is inside the DoH
  // URL since roadmap 4f) and return the certificate end date
  const r1 = await rotateSni(ctx, 'a1x', 'liisa', 'kids');
  assert.equal(r1.certificateEndDate, X509_DATE);
  const r2 = await rotateDownloadPath(ctx, 'a1x', 'liisa', 'kids');
  assert.equal(r2.certificateEndDate, X509_DATE);
});

void test('addProfile and rotateSni fail early on missing DOMAIN without mutating SQLite', async () => {
  const { ctx } = fixtureCtx({
    configEnv: 'ROOT_DOMAIN=example.org\n',
    rows: { profiles: LIFE_PROFILES },
  });
  lifeCtx(ctx);
  const before = readProfiles(ctx);

  assert.deepEqual(await kind(() => addProfile(ctx, 'a1x', 'liisa', 'extra')), {
    kind: 'failed',
    message: 'DOMAIN missing in config.env',
  });
  assert.deepEqual(await kind(() => rotateSni(ctx, 'a1x', 'liisa', 'kids')), {
    kind: 'failed',
    message: 'DOMAIN missing in config.env',
  });

  assert.deepEqual(readProfiles(ctx), before);
});
