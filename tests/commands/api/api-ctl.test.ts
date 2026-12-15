import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/api/api-ctl.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('api-ctl check prints JSON', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [programPaths.dig]: () => ({ stdout: '' }),
    [programPaths.journalctl]: () => ({ stdout: '' }),
    [programPaths.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.dependencies.runner = runner;
  ctx.dependencies.updateFetch = () =>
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

void test('api-ctl rejects invalid arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, [], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'action not allowed\n');
  // the JSON error line lets ctl() propagate the kind to the API
  assert.deepEqual(JSON.parse(stdoutText(noArgs.out)), {
    error: { kind: 'forbidden', message: 'action not allowed' },
  });

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['check', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'invalid arguments\n');
  assert.deepEqual(JSON.parse(stdoutText(extra.out)), {
    error: { kind: 'invalid', message: 'invalid arguments' },
  });

  const unknown = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], unknown.io), 1);
  assert.equal(stderrText(unknown.err), 'action not allowed\n');
  assert.deepEqual(JSON.parse(stdoutText(unknown.out)), {
    error: { kind: 'forbidden', message: 'action not allowed' },
  });
});

void test('api-ctl getAccount prints the account JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccount', 'a1x'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    contact?: string;
    partner?: string | null;
    profileCount?: number;
    userCount?: number;
  };
  assert.equal(data.account, 'a1x');
  assert.equal(data.contact, 'a1x@example.com');
  assert.equal(data.partner, null);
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

void test('api-ctl getAccountUsers prints the account users JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccountUsers', 'a1x'], io), 0);

  const rows = JSON.parse(stdoutText(out)) as {
    account?: string;
    accountLimit?: string;
    profiles?: { profile: string }[];
    user?: string;
    userLimit?: string;
  }[];
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    account: 'a1x',
    accountLimit: '500',
    profiles: [{ profile: 'default' }, { profile: 'kids' }],
    user: 'liisa',
    userLimit: '100',
  });
  assert.equal(rows[1]?.user, 'matti');
  assert.equal(stderrText(err), '');
});

void test('api-ctl getAccountUsers rejects invalid arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getAccountUsers'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'invalid arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getAccountUsers', 'a1x', 'x'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'invalid arguments\n');

  const upper = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getAccountUsers', 'A1x'], upper.io),
    1,
  );
  assert.equal(stderrText(upper.err), 'invalid arguments\n');
});

void test('api-ctl getAccountUsers propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccountUsers', 'none'], io), 1);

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
    user: 'liisa',
    userLimit: '100',
  });
  assert.equal(rows[3]?.account, 'b2y');
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUsers rejects extra arguments', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUsers', 'a1x'], io), 1);
  assert.equal(stderrText(err), 'invalid arguments\n');
});

void test('api-ctl getUser prints the user JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUser', 'a1x', 'liisa'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    accountLimit?: string;
    profiles?: { profile: string }[];
    user?: string;
    userLimit?: string;
  };
  assert.equal(data.user, 'liisa');
  assert.equal(data.account, 'a1x');
  assert.equal(data.accountLimit, '500');
  assert.equal(data.userLimit, '100');
  assert.deepEqual(data.profiles, [
    { profile: 'default' },
    { profile: 'kids' },
  ]);
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUser rejects invalid arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getUser'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'invalid arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'a1x', 'liisa', 'extra'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'invalid arguments\n');

  const upper = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'A1x', 'liisa'], upper.io),
    1,
  );
  assert.equal(stderrText(upper.err), 'invalid arguments\n');

  const emptyName = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'a1x', '_liisa'], emptyName.io),
    1,
  );
  assert.equal(stderrText(emptyName.err), 'invalid arguments\n');
});

void test('api-ctl getUser propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUser', 'a1x', 'nobody'], io), 1);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'not-found', message: 'user not found: a1x/nobody' },
  });
  assert.equal(stderrText(err), 'user not found: a1x/nobody\n');
});

void test('api-ctl getUserProfile prints the profile JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(
    await runMain(main, ctx, ['getUserProfile', 'a1x', 'liisa', 'default'], io),
    0,
  );

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    dlPath?: string;
    dohUrl?: string;
    domain?: string;
    dotName?: string;
    profile?: string;
    user?: string;
  };
  assert.deepEqual(data, {
    account: 'a1x',
    dlPath: 'p-aaaaaaaaaaaaaaaa',
    dohUrl: 'https://aaaaaaaaaaaaaaaa.example.com/dns-query',
    domain: 'example.com',
    dotName: 'aaaaaaaaaaaaaaaa.example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUserProfile rejects invalid arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getUserProfile'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'invalid arguments\n');

  const missing = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUserProfile', 'a1x', 'liisa'], missing.io),
    1,
  );
  assert.equal(stderrText(missing.err), 'invalid arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'a1x', 'liisa', 'default', 'x'],
      extra.io,
    ),
    1,
  );
  assert.equal(stderrText(extra.err), 'invalid arguments\n');

  const upper = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'A1x', 'liisa', 'default'],
      upper.io,
    ),
    1,
  );
  assert.equal(stderrText(upper.err), 'invalid arguments\n');

  const badUser = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'a1x', '_liisa', 'default'],
      badUser.io,
    ),
    1,
  );
  assert.equal(stderrText(badUser.err), 'invalid arguments\n');

  const digitUser = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'a1x', '1liisa', 'default'],
      digitUser.io,
    ),
    1,
  );
  assert.equal(stderrText(digitUser.err), 'invalid arguments\n');

  const badProfile = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'a1x', 'liisa', 'my_profile'],
      badProfile.io,
    ),
    1,
  );
  assert.equal(stderrText(badProfile.err), 'invalid arguments\n');
});

void test('api-ctl getUsage prints the scoped usage JSON', async () => {
  const { ctx } = fixtureCtx({
    stats: {
      '2026-11-14':
        'a1x/liisa/default 10 1\n' + 'b2y/anna/default 20 2\n' + '_all 30 3\n',
    },
  });
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getUsage', '1', 'a1x'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    accounts?: { account: string }[];
    total?: { blocked: number; queries: number; threats: number };
  };
  const accounts = data.accounts ?? [];
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].account, 'a1x');
  assert.deepEqual(data.total, { blocked: 1, queries: 10, threats: 0 });
  assert.equal(stderrText(err), '');
});

void test('api-ctl getUsage rejects bad days and account', async () => {
  const { ctx } = fixtureCtx();

  for (const args of [
    ['getUsage', '1.5', 'a1x'],
    ['getUsage', '1abc', 'a1x'],
    ['getUsage', '0x10', 'a1x'],
    ['getUsage', 'abc', 'a1x'],
    ['getUsage', '0', 'a1x'],
    ['getUsage', '91', 'a1x'],
    ['getUsage', '-1', 'a1x'],
    ['getUsage', '7', 'A1x'],
    ['getUsage', '7'],
    ['getUsage', '7', 'a1x', 'extra'],
  ]) {
    const { err, io } = makeIo();
    assert.equal(await runMain(main, ctx, args, io), 1, args.join(' '));
    assert.equal(stderrText(err), 'invalid arguments\n', args.join(' '));
  }
});

void test('api-ctl getUserProfile propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(
    await runMain(main, ctx, ['getUserProfile', 'a1x', 'liisa', 'none'], io),
    1,
  );

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'not-found', message: 'profile not found: a1x/liisa/none' },
  });
  assert.equal(stderrText(err), 'profile not found: a1x/liisa/none\n');

  // a profile name may start with a digit (NAME_PATTERN) — the shape passes
  // validation and the lookup reports not-found
  const digit = makeIo();
  assert.equal(
    await runMain(
      main,
      ctx,
      ['getUserProfile', 'a1x', 'liisa', '2nd'],
      digit.io,
    ),
    1,
  );
  assert.deepEqual(JSON.parse(stdoutText(digit.out)), {
    error: { kind: 'not-found', message: 'profile not found: a1x/liisa/2nd' },
  });
});
