// Tests for commands/system/build-public-page.ts — the exact
// stdout/stderr/exit through runMain; the typed results and fs side
// effects live in tests/core/system/status-page.test.ts.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/build-public-page.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureRows,
  installHandler,
  inText,
  makeIo,
  makeRunner,
  programPaths,
  PUB_PROFILES,
  pubCtx,
  seedStore,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('build-public-page unknown user → user not found, exit 1', async () => {
  const { ctx } = pubCtx();
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n'); // past the non-public-user prompt; the store check still fails
  assert.equal(await runMain(main, ctx, ['nxd', 'ghost'], io), 1);
  assert.equal(stderrText(err), 'user not found: nxd/ghost\n');
  assert.equal(stdoutText(out), '');
});

void test('build-public-page other user asks first (eof/n/y)', async () => {
  const { ctx } = pubCtx();
  // a second user with a default profile — the prompt precedes the build
  seedStore(
    ctx,
    fixtureRows({
      profiles: [
        ...PUB_PROFILES,
        {
          acct: 'a1x',
          dl: 'p-9999999999999999',
          profile: 'default',
          sni: '9999999999999999.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'liisa',
        },
      ],
    }),
  );
  const built = join(ctx.publicBuiltDir, 'index.html');
  // EOF → silent exit 1, nothing built
  const { err: e1, io: i1, out: o1 } = makeIo();
  i1.stdin = inText('');
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], i1), 1);
  assert.equal(stdoutText(o1), '');
  assert.equal(stderrText(e1), '');
  assert.equal(existsSync(built), false);
  // 'n' → cancelled, nothing built
  const { io: i2, out: o2 } = makeIo();
  i2.stdin = inText('n\n', true);
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], i2), 1);
  assert.equal(stdoutText(o2), 'cancelled\n');
  assert.equal(existsSync(built), false);
  // 'y' → the build proceeds
  const { io: i3, out: o3 } = makeIo();
  i3.stdin = inText('y\n');
  assert.equal(await runMain(main, ctx, ['a1x', 'liisa'], i3), 0);
  assert.equal(stdoutText(o3), 'built. publish with: public-page on\n');
});

void test('build-public-page prints the publish hint, exit 0', async () => {
  const { ctx } = pubCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stdoutText(out), 'built. publish with: public-page on\n');
  assert.equal(stderrText(err), '');
});

void test('build-public-page live update → live line, exit 0', async () => {
  const { ctx } = pubCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'old');
  const { runner } = makeRunner({ [programPaths.install]: installHandler });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    'built and updated the live page: https://example.org/\n',
  );
  assert.equal(stderrText(err), '');
});

void test('build-public-page install failure → child code, no success line', async () => {
  const { ctx } = pubCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'old');
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.match(stderrText(err), /exited with code 1\n$/);
  assert.equal(stdoutText(out), '');
});

void test('build-public-page missing template → cannot read, exit 1', async () => {
  const { ctx } = pubCtx();
  unlinkSync(ctx.publicPageTemplate);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), `cannot read ${ctx.publicPageTemplate}\n`);
  assert.equal(stdoutText(out), '');
});
