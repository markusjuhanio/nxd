// Tests for core/accounts/del-account.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { delAccount } from '../../../core/accounts/del-account.ts';
import {
  bin,
  errText,
  FIXTURE,
  fixtureCtx,
  installHandler,
  inText,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

// accounts.lua + a third account with no users.
const ACCTS_C3Z = FIXTURE.accountsLua.replace(
  '}\n',
  '  { id="c3z", contact="c3z@example.com", max_users=1, max_profiles=5 },\n}\n',
);

// del-account's runner: own_db counts (group existence), stdin
// transactions, install/sudo for applyLimit, reloadlists via bin.pihole.
const delAcctRunner = (opts: { groups?: string } = {}) => {
  const txns: string[] = [];
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: opts.groups ?? '0\n' };
      }
      txns.push(stdin);
      return {};
    },
  });
  return { calls, runner, txns };
};

void test('del-account refuses accounts with users', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  // a1x has a1x_liisa + a1x_matti (sort -u, tr '\n' ' ' → trailing space)
  assert.equal(await delAccount(ctx, ['a1x'], io), 1);
  assert.equal(
    errText(err),
    'account a1x still has users: a1x_liisa a1x_matti \n' +
      'delete them first with del-user.\n',
  );
  // errors before any prompt
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await delAccount(ctx, [], i2), 1);
  assert.equal(errText(e2), 'usage: del-account <account>\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await delAccount(ctx, ['Bad'], i3), 1);
  assert.equal(errText(e3), 'invalid name: Bad\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await delAccount(ctx, ['ghost'], i4), 1);
  assert.equal(errText(e4), 'unknown account: ghost\n');
});

void test('del-account happy path without own groups', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { calls, runner, txns } = delAcctRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  io.in = inText('y\n', true);
  assert.equal(await delAccount(ctx, ['c3z'], io), 0);
  assert.ok(errText(err).includes('delete account c3z? (y/n) '));
  assert.equal(outText(out), 'account c3z deleted.\n');
  // the account row is gone from accounts.lua
  assert.ok(!readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="a1x"'));
  // rate limit cleared + no own groups → no drop transaction, no reload
  assert.equal(txns.length, 0);
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('@c3z'));
  assert.ok(calls.some((c) => c.argv[0] === bin.install));
});

void test('del-account drops own groups when present', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { runner, txns } = delAcctRunner({ groups: '2\n' });
  ctx.runner = runner;
  const { io, out } = makeIo();
  io.in = inText('yes\n');
  assert.equal(await delAccount(ctx, ['c3z'], io), 0);
  assert.equal(outText(out), 'account c3z deleted.\n');
  // own_drop transaction over aa_/ad_ groups, then reloadlists
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'aa_c3z', 'ad_c3z'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
});

void test('del-account confirm outcomes', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { runner } = delAcctRunner();
  ctx.runner = runner;
  // 'n' → cancelled, account kept
  const { io: i1, out: o1 } = makeIo();
  i1.in = inText('n\n', true);
  assert.equal(await delAccount(ctx, ['c3z'], i1), 1);
  assert.equal(outText(o1), 'cancelled\n');
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
  // EOF → silent exit 1 (bash read failure under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y'); // partial line, no newline → EOF
  assert.equal(await delAccount(ctx, ['c3z'], i2), 1);
  assert.equal(outText(o2), '');
  assert.equal(errText(e2), '');
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
});
