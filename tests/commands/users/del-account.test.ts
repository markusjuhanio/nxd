// Tests for commands/users/del-account.ts — exact stdout/stderr/exit
// code via runMain (core/commands split step 4; the text checks moved
// here from the deleted core command test). Account state asserts read
// the store since roadmap 2 b2-2.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-account.ts';
import { readAccountRow } from '../../../core/accounts/accounts.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { listLimitRows } from '../../../core/store/tables/limits.ts';
import { listOwnDomainRows } from '../../../core/store/tables/own-domains.ts';
import {
  ACCTS_C3Z,
  cpHandler,
  fixtureCtx,
  fixtureRows,
  installHandler,
  inText,
  makeIo,
  makeRunner,
  ownRows,
  programPaths,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// fixtureCtx with the c3z account set seeded into the store
const c3zCtx = () => {
  const t = fixtureCtx();
  seedStore(t.ctx, fixtureRows({ accounts: ACCTS_C3Z }));
  return t;
};

void test('del-account refuses before the prompt', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: del-account <account>\n');
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['Bad'], i2), 1);
  assert.equal(stderrText(e2), 'invalid name: Bad\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ghost'], i3), 1);
  assert.equal(stderrText(e3), 'unknown account: ghost\n');
  // a1x has a1x_liisa + a1x_matti (sort -u, tr '\n' ' ' → trailing space)
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x'], i4), 1);
  assert.equal(
    stderrText(e4),
    'account a1x still has users: liisa matti \n' +
      'delete them first with del-user.\n',
  );
});

void test('del-account confirm outcomes', async () => {
  const { ctx } = c3zCtx();
  // 'n' → cancelled, account kept
  const { io: i1, out: o1 } = makeIo();
  i1.stdin = inText('n\n', true);
  assert.equal(await runMain(main, ctx, ['c3z'], i1), 1);
  assert.equal(stdoutText(o1), 'cancelled\n');
  assert.notEqual(readAccountRow(ctx, 'c3z'), null);
  // EOF → silent exit 1 (bash read failure under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.stdin = inText('y'); // partial line, no newline → EOF
  assert.equal(await runMain(main, ctx, ['c3z'], i2), 1);
  assert.equal(stdoutText(o2), '');
  assert.equal(stderrText(e2), '');
  assert.notEqual(readAccountRow(ctx, 'c3z'), null);
});

void test('del-account happy path', async () => {
  const { ctx } = c3zCtx();
  // C2-1 — the account's own-domain rows drop with the delete
  ownRows(ctx, [
    {
      acct: 'c3z',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'account',
      name: 'bad.example.com',
      profile: '',
      user: '',
    },
  ]);
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n', true);
  assert.equal(await runMain(main, ctx, ['c3z'], io), 0);
  assert.ok(stderrText(err).includes('delete account c3z? (y/n) '));
  assert.equal(stdoutText(out), 'account c3z deleted.\n');
  assert.equal(readAccountRow(ctx, 'c3z'), null);
  assert.notEqual(readAccountRow(ctx, 'a1x'), null);
  const db = openStore(ctx.dataDb);
  try {
    assert.ok(
      !listLimitRows(db).some((l) => l.scope === 'account' && l.acct === 'c3z'),
    );
    assert.equal(listOwnDomainRows(db).length, 0);
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  // the drop rides the delete's own audit line now — no separate
  // own-domain drop line exists
  assert.ok(log.includes('del-account c3z'));
  assert.ok(!log.includes('own-domain drop'));
});

// Step-4 delta (plan Limits): a failed post-commit publish exits with
// the child's code; runMain adds the stderrText line.
void test('del-account publish failure prints the stderrText line', async () => {
  const { ctx } = c3zCtx();
  // the cdb install fails → the committed account delete stays in
  // place while the publish error propagates
  ctx.dependencies.runner = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.install]: (argv) =>
      argv.some((a) => a.endsWith('.cdb')) ? { code: 9 } : installHandler(argv),
  }).runner;
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  assert.equal(await runMain(main, ctx, ['c3z'], io), 9);
  assert.ok(stderrText(err).includes('exited with code 9'));
  assert.equal(stdoutText(out), '');
  assert.equal(readAccountRow(ctx, 'c3z'), null);
});
