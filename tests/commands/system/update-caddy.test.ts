// Tests for commands/system/update-caddy.ts — the exact
// stdout/stderr/exit through runMain per outcome; the spawn sequence and
// emit lines live in tests/core/system/caddy.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/system/update-caddy.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  fixtureCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

// fixtures; module list
const CADDY_V_OLD = 'v2.8.4 h1:oldbuild\n';
const CADDY_V_NEW = 'v2.9.0 h1:newbuild\n';
const MODULES_OK = 'http.handlers.ovh\nhttp.handlers.layer4\n';
const CADDY_OVH_ENV = [
  'OVH_ENDPOINT=https://api.ovh.test/1.0',
  'OVH_APPLICATION_KEY=appkey',
  'OVH_APPLICATION_SECRET=appsecret',
  'OVH_CONSUMER_KEY=conkey',
  '',
].join('\n');

// The built binary's argv[0] is a random mkdtemp path → the '*' fallback
// dispatches on argv[1]; programPaths.caddy version answers OLD until the swap
// install lands, then NEW (same fake as the core test)
const caddyRunner = (
  o: {
    isActiveCode?: number;
    listModules?: string;
  } = {},
) => {
  let installed = false;
  return makeRunner({
    '*': (argv) => {
      if (argv[1] === 'list-modules') {
        return { stdout: o.listModules ?? MODULES_OK };
      }
      if (argv[1] === 'version') {
        return { stdout: CADDY_V_NEW };
      }
      if (argv[1] === 'validate') {
        return {};
      }
      return {};
    },
    [programPaths.caddy]: () => ({
      stdout: installed ? CADDY_V_NEW : CADDY_V_OLD,
    }),
    [programPaths.chown]: () => ({}),
    [programPaths.cp]: () => ({}),
    [programPaths.install]: () => {
      installed = true;
      return {};
    },
    [programPaths.systemctl]: (argv) =>
      argv[1] === 'is-active' ? { code: o.isActiveCode ?? 0 } : {},
    [programPaths.xcaddy]: () => ({}),
  });
};

void test('update-caddy --build-only prints versions, exit 0', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['--build-only'], io), 0);
  assert.equal(
    stdoutText(out),
    'old version: v2.8.4 h1:oldbuild\n' +
      'new version: v2.9.0 h1:newbuild\n' +
      'build ok, not installed\n',
  );
  assert.equal(stderrText(err), '');
});

void test('update-caddy ok prints the running version, exit 0', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    stdoutText(out),
    'old version: v2.8.4 h1:oldbuild\n' +
      'new version: v2.9.0 h1:newbuild\n' +
      'ok: Caddy running, version v2.9.0 h1:newbuild\n',
  );
  assert.equal(stderrText(err), '');
});

void test('update-caddy missing module prints to stderr, exit 1', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner({
    listModules: 'http.handlers.layer4\n',
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stdoutText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(stderrText(err), 'ovh module missing\n');
});

void test('update-caddy failed start restores, exit 1', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner({ isActiveCode: 3 });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stdoutText(out),
    'old version: v2.8.4 h1:oldbuild\n' + 'new version: v2.9.0 h1:newbuild\n',
  );
  assert.equal(
    stderrText(err),
    'Caddy failed to start, restoring previous binary\n' +
      'new caddy failed to start; previous binary restored\n',
  );
});
