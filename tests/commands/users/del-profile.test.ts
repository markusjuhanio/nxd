// Tests for commands/users/del-profile.ts — exact stdout/stderr/exit
// code via runMain. The prompt lives in the command (confirm); error
// lines that bash printed on stdout ('profile not found', 'config
// check failed') are stderr now.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-profile.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore, readStore } from '../../../core/store/db.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import { getProfileRow } from '../../../core/store/tables/users.ts';
import {
  fixtureCtx,
  inText,
  LIFE_PROFILES,
  lifeRunner,
  makeIo,
  makeRunner,
  ownRows,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('del-profile happy path cleans everything', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  // profile dir + uuid state exist before deletion
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  writeFileSync(join(ctx.profileStateDir, 'a1x-liisa-kids.uuid'), 'u1\nu2\n');
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  assert.equal(stderrText(err), '');
  assert.equal(stdoutText(out), 'deleted a1x/liisa/kids.\n');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x', 'liisa', 'kids'), null);
    assert.ok(getProfileRow(db, 'a1x', 'liisa', 'default') !== null);
  } finally {
    db.close();
  }
  // mobileconfig dir + uuid state gone
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.equal(
    existsSync(join(ctx.profileStateDir, 'a1x-liisa-kids.uuid')),
    false,
  );
});

void test('del-profile confirm outcomes and errors', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.dependencies.runner = lifeRunner().runner;
  // 'n' → cancelled, row kept
  const { io: i1, out: o1 } = makeIo();
  i1.stdin = inText('n\n', true);
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], i1), 1);
  assert.equal(stdoutText(o1), 'cancelled\n');
  // EOF without newline → silent exit 1 (bash read under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.stdin = inText('y');
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], i2), 1);
  assert.equal(stdoutText(o2), '');
  assert.equal(stderrText(e2), '');
  // arg errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, [], i3), 1);
  assert.equal(
    stderrText(e3),
    'usage: del-profile <account> <user> <profile>\n',
  );
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'Bad'], i4), 1);
  assert.equal(stderrText(e4), 'invalid name: Bad\n');
  // 'profile not found' is stderr now (was stdout in bash)
  const { err: e5, io: i5, out: o5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'nope'], i5), 1);
  assert.equal(stderrText(e5), 'profile not found: a1x/liisa/nope\n');
  assert.equal(stdoutText(o5), '');
});

void test('del-profile post-commit failure keeps the deletion', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  // the bundle publish fails after the store txn committed — the row
  // stays deleted (no .bak restore exists anymore)
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 9 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  // an ExecError propagates the child's own exit code (runMain's
  // mapping) — the install died with 9
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 9);
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getProfileRow(db, 'a1x', 'liisa', 'kids'), null);
    assert.ok(getProfileRow(db, 'a1x', 'liisa', 'default') !== null);
  } finally {
    db.close();
  }
  assert.notEqual(stderrText(err), '');
  assert.equal(stdoutText(out), '');
});

void test('del-profile drops the profile own-domain rows', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  // C2-1 — the drop is unconditional now: the kids rows go, the
  // user-level row survives
  ownRows(ctx, [
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      profile: 'kids',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  ctx.dependencies.runner = lifeRunner().runner;
  const { io } = makeIo();
  io.stdin = inText('yes\n');
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'kids'], io), 0);
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  // the drop rides the delete's own audit line now — no separate
  // own-domain drop line exists
  assert.ok(log.includes('del-profile a1x/liisa/kids'));
  assert.ok(!log.includes('own-domain drop'));
});
