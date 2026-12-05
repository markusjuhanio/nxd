import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/api/api-ctl.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  blkEntry,
  fixtureCtx,
  makeIo,
  makeRunner,
  seedBundle,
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

void test('api-ctl getAccountUsers rejects bad arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getAccountUsers'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'bad arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getAccountUsers', 'a1x', 'x'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const upper = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getAccountUsers', 'A1x'], upper.io),
    1,
  );
  assert.equal(stderrText(upper.err), 'bad arguments\n');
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
  assert.equal(stderrText(err), 'bad arguments\n');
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

void test('api-ctl getUser rejects bad arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['getUser'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'bad arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'a1x', 'liisa', 'extra'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const upper = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'A1x', 'liisa'], upper.io),
    1,
  );
  assert.equal(stderrText(upper.err), 'bad arguments\n');

  const emptyName = makeIo();
  assert.equal(
    await runMain(main, ctx, ['getUser', 'a1x', '_liisa'], emptyName.io),
    1,
  );
  assert.equal(stderrText(emptyName.err), 'bad arguments\n');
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

// submitScan — the public report form's intake. The free prechecks are
// faked the way the scan-domain tests do it (dig + local lists); a plain
// NOERROR reaches the queue and answers the public 'received' status.
const submitCtx = (digStatus = 'NOERROR') => {
  const { ctx } = fixtureCtx();
  ctx.deps.runner = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({
      stdout: `;; ->>HEADER<<- opcode: QUERY, status: ${digStatus}, id: 1\n`,
    }),
  }).runner;
  return ctx;
};

void test('api-ctl submitScan prints only the public host and status', async () => {
  const ctx = submitCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['submitScan', 'example.net'], io), 0);

  // queued scan maps to 'received'; internal kinds and the queue row
  // stay out of the public answer
  assert.deepEqual(JSON.parse(stdoutText(out)), {
    host: 'example.net',
    status: 'received',
  });
  assert.equal(stderrText(err), '');
});

void test('api-ctl submitScan answers nonexistent on NXDOMAIN', async () => {
  const ctx = submitCtx('NXDOMAIN');
  const { io, out } = makeIo();

  assert.equal(
    await runMain(main, ctx, ['submitScan', 'ghost.example'], io),
    0,
  );

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    host: 'ghost.example',
    status: 'nonexistent',
  });
});

void test('api-ctl submitScan answers official for an official domain', async () => {
  const ctx = submitCtx();
  const { io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['submitScan', 'kela.fi'], io), 0);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    host: 'kela.fi',
    status: 'official',
  });
});

void test('api-ctl submitScan answers whitelisted for an allow-listed host', async () => {
  const ctx = submitCtx();
  mkdirSync(ctx.listsSrcDir, { recursive: true });
  writeFileSync(
    join(ctx.listsSrcDir, 'nxd-whitelist.txt'),
    '||white.example^\n',
  );
  const { io, out } = makeIo();

  assert.equal(
    await runMain(main, ctx, ['submitScan', 'sub.white.example'], io),
    0,
  );

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    host: 'sub.white.example',
    status: 'whitelisted',
  });
});

void test('api-ctl submitScan answers blocked for a block-listed host', async () => {
  const ctx = submitCtx();
  seedBundle(ctx, { blocklist: [blkEntry('blocked.example', 1, 1)] });
  const { io, out } = makeIo();

  assert.equal(
    await runMain(main, ctx, ['submitScan', 'blocked.example'], io),
    0,
  );

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    host: 'blocked.example',
    status: 'blocked',
  });
});

void test('api-ctl submitScan propagates invalid input as error JSON', async () => {
  const ctx = submitCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['submitScan', 'not a domain'], io), 1);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'invalid', message: 'invalid domain or url' },
  });
  assert.equal(stderrText(err), 'invalid domain or url\n');
});

void test('api-ctl submitScan rejects bad arguments', async () => {
  const ctx = submitCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, ['submitScan'], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'bad arguments\n');

  const extra = makeIo();
  assert.equal(
    await runMain(main, ctx, ['submitScan', 'example.net', 'x'], extra.io),
    1,
  );
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const tooLong = makeIo();
  assert.equal(
    await runMain(main, ctx, ['submitScan', 'a'.repeat(2049)], tooLong.io),
    1,
  );
  assert.equal(stderrText(tooLong.err), 'bad arguments\n');
});
