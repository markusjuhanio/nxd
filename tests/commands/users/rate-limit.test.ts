// Tests for commands/users/rate-limit.ts — exact stdout/stderr/exit code
// via runMain. applyRateLimit throws now: the write-mode failures exit
// non-zero with the message on stderr.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/rate-limit.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { listLimitRows } from '../../../core/store/tables/limits.ts';
import {
  cpHandler,
  FIXTURE_NOW,
  fixtureCtx,
  fixtureRows,
  installHandler,
  makeCtx,
  makeIo,
  makeRunner,
  nonBundleInstalls,
  programPaths,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

const USAGE =
  'usage: rate-limit [ip|@<account>|<account> <user>] [qps]  (no args lists)\n';

const userLimit = (
  db: Parameters<typeof listLimitRows>[0],
  acct: string,
  user: string,
) => {
  return listLimitRows(db).find(
    (l) => l.scope === 'user' && l.acct === acct && l.user === user,
  );
};

// read mode: sorted keys, _ip displayed as ip.
void test('rate-limit read modes', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    '@a1x 500 qps\nip 50 qps\na1x/liisa 100 qps\nb2y/anna 0 qps\n',
  );
  assert.equal(stderrText(err), '');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], io2), 0);
  // single-target read has NO ' qps' suffix
  assert.equal(stdoutText(out2), 'a1x/liisa 100\n');
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ip'], io3), 0);
  assert.equal(stdoutText(out3), 'ip 50\n');
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x'], io4), 0);
  assert.equal(stdoutText(out4), '@a1x 500\n');
  // unknown pairs read as 'no limit' (read mode never checks existence)
  const { io: io5, out: out5 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost'], io5), 0);
  assert.equal(stdoutText(out5), 'a1x/ghost no limit\n');
  // empty limits table → 'no limits set'
  const { ctx: ctx2 } = makeCtx({}, NOW);
  seedStore(ctx2, fixtureRows({ limits: [] }));
  const { io: io6, out: out6 } = makeIo();
  assert.equal(await runMain(main, ctx2, [], io6), 0);
  assert.equal(stdoutText(out6), 'no limits set\n');
});

// write mode through applyRateLimit.
void test('rate-limit write modes', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '75'], io), 0);
  assert.equal(stdoutText(out), 'limit for a1x/liisa: 75 qps per profile\n');
  assert.equal(stderrText(err), '');
  // the write commits to the store; the bundle publish installs under
  // bundleDir only
  assert.equal(nonBundleInstalls(calls, ctx).length, 0);
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(userLimit(db, 'a1x', 'liisa')?.value, '75');
  } finally {
    db.close();
  }
  // _ip writes 'per-IP limit' and restarts dnsdist
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ip', '25'], io2), 0);
  assert.equal(stdoutText(out2), 'per-IP limit: 25 qps (0 = off)\n');
  assert.ok(calls.some((c) => c.argv[0] === programPaths.systemctl));
  // account limit
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x', '200'], io3), 0);
  assert.equal(
    stdoutText(out3),
    'limit for account a1x: 200 qps shared by all its profiles\n',
  );
  // qps '0' removes a user key
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '0'], io4), 0);
  assert.equal(stdoutText(out4), 'limit removed from a1x/liisa\n');
  const db2 = openStore(ctx.dataDb);
  try {
    assert.ok(userLimit(db2, 'a1x', 'liisa') === undefined);
  } finally {
    db2.close();
  }
});

void test('rate-limit parseInt64 decimal semantics', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  // '08'/'010' are DECIMAL in [ ] compares: 8 and 10, stored verbatim
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '08'], io), 0);
  assert.equal(stdoutText(out), 'limit for a1x/liisa: 08 qps per profile\n');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '010'], io2), 0);
  assert.equal(stdoutText(out2), 'limit for a1x/liisa: 010 qps per profile\n');
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(userLimit(db, 'a1x', 'liisa')?.value, '010');
  } finally {
    db.close();
  }
});

void test('rate-limit errors and publish failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', 'abc'], io), 1);
  assert.equal(stderrText(err), 'limit must be a number\n');
  // past u32 max — '>>> 0' would wrap the stored qps
  const { err: errOver, io: ioOver } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', '5000000000'], ioOver),
    1,
  );
  assert.equal(stderrText(errOver), 'limit must be a number\n');
  // one bare non-'@' arg is a usage error
  const { err: errU, io: ioU } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa'], ioU), 1);
  assert.equal(stderrText(errU), USAGE);
  // more than 3 args is a usage error
  const { err: errMany, io: ioMany } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x', 'liisa', '10', 'extra'], ioMany),
    1,
  );
  assert.equal(stderrText(errMany), USAGE);
  // invalid account or user name
  const { err: errBadAcct, io: ioBadAcct } = makeIo();
  assert.equal(await runMain(main, ctx, ['@BAD!', '5'], ioBadAcct), 1);
  assert.equal(
    stderrText(errBadAcct),
    'name must be a-z0-9 (account: @name)\n',
  );
  const { err: errBadUser, io: ioBadUser } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'BAD!', '5'], ioBadUser), 1);
  assert.equal(stderrText(errBadUser), 'use a-z and 0-9 in names\n');
  // ip 0 prints the per-IP line
  const { io: ioIp0, out: outIp0 } = makeIo();
  assert.equal(await runMain(main, ctx, ['ip', '0'], ioIp0), 0);
  assert.equal(stdoutText(outIp0), 'per-IP limit: 0 qps (0 = off)\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@ghost', '5'], io2), 1);
  assert.equal(stderrText(err2), 'no such account: ghost\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'ghost', '5'], io3), 1);
  assert.equal(stderrText(err3), 'no such user: a1x/ghost\n');
  // publish failure (the cdb install denied) surfaces the ExecError —
  // the store commit and the audit line already landed
  const { runner: runner2 } = makeRunner({
    [programPaths.cp]: cpHandler,
    [programPaths.install]: (argv) =>
      argv.some((a) => a.endsWith('.cdb'))
        ? { code: 1, stderr: 'install: denied\n' }
        : installHandler(argv),
    [programPaths.systemctl]: () => ({}),
  });
  ctx.dependencies.runner = runner2;
  const { err: err4, io: io4, out: out4 } = makeIo();
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa', '9'], io4), 1);
  assert.equal(stdoutText(out4), '');
  assert.match(stderrText(err4), /exited with code 1/);
});
