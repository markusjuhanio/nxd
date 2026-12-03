import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/api/api-ctl.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  fixtureCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('api-ctl check prints JSON', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.deps.runner = runner;
  ctx.deps.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['check'], io), 0);

  const text = stdoutText(out);
  assert.ok(text.endsWith('\n'));
  const data = JSON.parse(text) as {
    servicesDown?: unknown;
    warn?: unknown;
  };
  assert.ok(Array.isArray(data.servicesDown));
  assert.ok(Array.isArray(data.warn));
  assert.equal(stderrText(err), '');
});

void test('api-ctl rejects bad arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, [], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'action not allowed\n');

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['check', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const unknown = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], unknown.io), 1);
  assert.equal(stderrText(unknown.err), 'action not allowed\n');
});

void test('api-ctl getAccount prints the account JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccount', 'a1x'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    contact?: string;
    profileCount?: number;
    userCount?: number;
  };
  assert.equal(data.account, 'a1x');
  assert.equal(data.contact, 'a1x@example.com');
  assert.equal(data.profileCount, 3);
  assert.equal(data.userCount, 2);
  assert.equal(stderrText(err), '');
});

void test('api-ctl getAccount propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccount', 'none'], io), 1);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'not-found', message: 'unknown account: none' },
  });
  assert.equal(stderrText(err), 'unknown account: none\n');
});

void test('api-ctl getUsers prints the users JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUsers'], io), 0);

  const rows = JSON.parse(stdoutText(out)) as {
    account?: string;
    accountLimit?: string;
    profile?: string;
    user?: string;
    userLimit?: string;
  }[];
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], {
    account: 'a1x',
    accountLimit: '500',
    profile: 'default',
    user: 'a1x_liisa',
    userLimit: '100',
  });
  assert.equal(rows[3]?.account, 'b2y');
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUsers rejects extra arguments', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUsers', 'a1x'], io), 1);
  assert.equal(stderrText(err), 'bad arguments\n');
});

void test('api-ctl getUser resolves a name to the full user id', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUser', 'liisa'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    accountLimit?: string;
    profiles?: { profile: string }[];
    user?: string;
    userLimit?: string;
  };
  assert.equal(data.user, 'a1x_liisa');
  assert.equal(data.account, 'a1x');
  assert.equal(data.accountLimit, '500');
  assert.equal(data.userLimit, '100');
  assert.deepEqual(data.profiles, [
    { profile: 'default' },
    { profile: 'kids' },
  ]);
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUser accepts the full user id', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUser', 'a1x_liisa'], io), 0);

  const data = JSON.parse(stdoutText(out)) as { user?: string };
  assert.equal(data.user, 'a1x_liisa');
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUser rejects bad arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getUser'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'bad arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'liisa', 'extra'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const upper = makeIo();
  assert.equal(await runMain(main, ctx, ['getUser', 'A1x'], upper.io), 1);
  assert.equal(stderrText(upper.err), 'bad arguments\n');

  const emptyName = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', '_liisa'], emptyName.io),
    1,
  );
  assert.equal(stderrText(emptyName.err), 'bad arguments\n');
});

void test('api-ctl getUser propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUser', 'nobody'], io), 1);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'not-found', message: 'user not found: nobody' },
  });
  assert.equal(stderrText(err), 'user not found: nobody\n');
});
