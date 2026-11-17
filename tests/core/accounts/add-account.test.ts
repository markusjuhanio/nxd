// Tests for core/accounts/add-account.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

import { addAccount } from '../../../core/accounts/add-account.ts';
import {
  bin,
  errText,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  installHandler,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('add-account explicit id and generated id', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await addAccount(ctx, ['new@example.com', 's5t01'], io), 0);
  assert.equal(outText(out), 'account created: s5t01\n');
  assert.equal(errText(err), '');
  const accounts = readFileSync(ctx.accountsLua, 'utf8');
  assert.ok(
    accounts.includes(
      '{ id="s5t01", contact="new@example.com", max_users=5, max_profiles=20 },',
    ),
  );
  // applyLimit wrote the shared 150 qps account limit
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('["@s5t01"] = 150,'));
  // generated id: a + 6 hex
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await addAccount(ctx, ['gen@example.com'], io2), 0);
  const m = /^account created: (a[0-9a-f]{6})\n$/.exec(outText(out2));
  assert.ok(m);
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes(`id="${m[1]}"`));
});

void test('add-account creates missing accounts.lua', async () => {
  const { ctx } = makeCtx(
    {
      configEnv: FIXTURE.configEnv,
      limitsLua: FIXTURE.limitsLua,
      usersLua: FIXTURE.usersLua,
    },
    NOW,
  );
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await addAccount(ctx, ['first@example.com', 'f5t01'], io), 0);
  assert.equal(outText(out), 'account created: f5t01\n');
  const st = statSync(ctx.accountsLua);
  assert.equal(st.mode & 0o777, 0o640);
  assert.equal(
    readFileSync(ctx.accountsLua, 'utf8'),
    'return {\n{ id="f5t01", contact="first@example.com", max_users=5, max_profiles=20 },\n}\n',
  );
});

void test('add-account validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await addAccount(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: add-account <contact-email> [id]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await addAccount(ctx, ['notanemail'], io2), 1);
  assert.equal(errText(err2), 'contact must be an email address\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await addAccount(ctx, ['c@e.com', 'A_B'], io3), 1);
  assert.equal(errText(err3), 'invalid id: use a-z and 0-9, 2-16 chars\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await addAccount(ctx, ['c@e.com', 'a1x'], io4), 1);
  assert.equal(errText(err4), 'account already exists: a1x\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(await addAccount(ctx, ['a1x@example.com', 'zz9'], io5), 1);
  assert.equal(errText(err5), 'contact already has an account\n');
});
