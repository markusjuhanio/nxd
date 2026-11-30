// Tests for commands/users/del-user.ts — exact stdout/stderr/exit code
// via runMain. `confirm` without the `eofPartial` option per the split
// decision: EOF without a newline exits silently — empty stdin and a
// bare 'y' alike. 'user not found' and 'stopped' are stderr now (stdout in bash).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/del-user.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore } from '../../../core/store/db.ts';
import { getUserRow, listLimitRows } from '../../../core/store/entities.ts';
import {
  bin,
  fixtureCtx,
  installHandler,
  inText,
  LIFE_PROFILES,
  lifeRunner,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('del-user confirm and full delete', async () => {
  const { ctx } = fixtureCtx({
    rows: { profiles: LIFE_PROFILES },
    stats: {
      '20261113':
        'a1x_liisa/default 5\na1x_liisa/kids 3\na1x_matti/default 9\n',
    },
  });
  ctx.deps.runner = lifeRunner().runner;
  const { io, out } = makeIo();
  // empty stdin → eof → SILENT exit 1 (no 'cancelled'); the 'profiles
  // in' line precedes the prompt
  io.in = inText('');
  assert.equal(await runMain(main, ctx, ['liisa'], io), 1);
  assert.equal(stdoutText(out), 'profiles in a1x_liisa: default kids\n');
  // 'ye' garbage → cancelled
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('ye\n');
  assert.equal(await runMain(main, ctx, ['liisa'], i2), 1);
  assert.equal(
    stdoutText(o2),
    'profiles in a1x_liisa: default kids\ncancelled\n',
  );
  // bare 'y' WITHOUT newline → eof → does NOT proceed (aligned with the
  // other deletes; the store rows stay untouched)
  const { io: i3, out: o3 } = makeIo();
  i3.in = inText('y');
  assert.equal(await runMain(main, ctx, ['liisa'], i3), 1);
  assert.equal(stdoutText(o3), 'profiles in a1x_liisa: default kids\n');
  const db0 = openStore(ctx.dataDb);
  try {
    assert.ok(getUserRow(db0, 'a1x_liisa') !== null);
  } finally {
    db0.close();
  }
  // 'y\n' → full delete
  const { io: i4, out: o4 } = makeIo();
  i4.in = inText('y\n');
  assert.equal(await runMain(main, ctx, ['liisa'], i4), 0);
  const text = stdoutText(o4);
  assert.ok(text.startsWith('profiles in a1x_liisa: default kids\n'));
  assert.ok(text.includes('deleted a1x_liisa/default.\n'));
  assert.ok(text.includes('deleted a1x_liisa/kids.\n'));
  assert.ok(text.includes('user a1x_liisa deleted.\n'));
  // the store keeps only matti's rows; the limits key is gone
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(getUserRow(db, 'a1x_liisa'), null);
    assert.ok(getUserRow(db, 'a1x_matti') !== null);
    assert.ok(!listLimitRows(db).some((l) => l.key === 'a1x_liisa'));
  } finally {
    db.close();
  }
});

void test('del-user not found and mid-loop stop', async () => {
  const { ctx } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  ctx.deps.runner = lifeRunner().runner;
  const { err, io, out } = makeIo();
  // 'user not found' is stderr now (was stdout)
  assert.equal(await runMain(main, ctx, ['ghost'], io), 1);
  assert.equal(
    stderrText(err),
    'user not found: ghost (use the full id, e.g. nxd_public)\n',
  );
  assert.equal(stdoutText(out), '');
  // the second profile's delete txn publish fails → 'stopped' after
  // the first profile was already deleted; the cause lands on stderr
  // before the 'stopped' line (stdout+stderr in bash, both stderr now)
  const { ctx: ctx2 } = fixtureCtx({ rows: { profiles: LIFE_PROFILES } });
  let usersCdbInstalls = 0;
  ctx2.deps.runner = makeRunner({
    // each profile delete publishes users.cdb once — the kids txn
    // install is the second one
    [bin.install]: (argv) =>
      argv.some((a) => a.endsWith('users.cdb')) && ++usersCdbInstalls === 2
        ? { code: 9 }
        : installHandler(argv),
  }).runner;
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y\n');
  assert.equal(await runMain(main, ctx2, ['liisa'], i2), 1);
  const t2 = stdoutText(o2);
  assert.ok(t2.includes('deleted a1x_liisa/default.\n'));
  assert.ok(!t2.includes('user a1x_liisa deleted.'));
  const e2t = stderrText(e2);
  assert.ok(e2t.includes('exited with code 9'));
  assert.ok(e2t.includes('stopped: could not delete kids\n'));
  // the kids row went in the committed txn — the store delete stands
  // even though the cdb install died
  const db2 = openStore(ctx2.dataDb);
  try {
    assert.equal(getUserRow(db2, 'a1x_liisa'), null);
  } finally {
    db2.close();
  }
});
