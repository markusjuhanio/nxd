// Tests for core/system/update-caddy.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { updateCaddy } from '../../../core/system/update-caddy.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

// update-caddy.sh:9,18,35 fixtures; :15-17 module list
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
// dispatches on argv[1]; bin.caddy version answers OLD until the swap
// install lands, then NEW (update-caddy.sh:9 vs :35 — same path, the
// install replaced its content)
const caddyRunner = (
  o: {
    buildCode?: number;
    isActiveCode?: number;
    listModules?: string;
    validateCode?: number;
    versionCode?: number;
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
        return { code: o.validateCode ?? 0 };
      }
      return {};
    },
    [bin.caddy]: () =>
      o.versionCode !== undefined
        ? { code: o.versionCode }
        : { stdout: installed ? CADDY_V_NEW : CADDY_V_OLD },
    [bin.chown]: () => ({}),
    [bin.cp]: () => ({}),
    [bin.install]: () => {
      installed = true;
      return {};
    },
    [bin.systemctl]: (argv) =>
      argv[1] === 'is-active' ? { code: o.isActiveCode ?? 0 } : {},
    [bin.xcaddy]: () => ({ code: o.buildCode ?? 0 }),
  });
};

void test('update-caddy --build-only stops before the swap', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:9-23 — version, build, module checks, version,
  // --build-only exit; nothing from :25 on
  assert.equal(await updateCaddy(ctx, ['--build-only'], io), 0);
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\nbuild ok, not installed\n',
  );
  assert.equal(calls.length, 4);
  const built = calls[2].argv[0] ?? '';
  assert.ok(built.includes('nxd-caddy-'));
  assert.ok(built.endsWith('/caddy'));
  assert.deepEqual(calls[0].argv, [bin.caddy, 'version']);
  assert.deepEqual(calls[1].argv.slice(0, 7), [
    bin.xcaddy,
    'build',
    '--with',
    'github.com/caddy-dns/ovh',
    '--with',
    'github.com/mholt/caddy-l4',
    '--output',
  ]);
  assert.equal(calls[1].argv.at(-1), built);
  // update-caddy.sh:6,10 — GOMAXPROCS + the PATH augmentation on xcaddy
  const xcaddyEnv = calls[1].options.env as Record<string, string>;
  assert.equal(xcaddyEnv.GOMAXPROCS, '2');
  assert.ok(xcaddyEnv.PATH.endsWith(':/usr/local/go/bin:/home/markus/go/bin'));
  assert.deepEqual(calls[2].argv, [built, 'list-modules']);
  assert.deepEqual(calls[3].argv, [built, 'version']);
});

void test('update-caddy swaps the binary and reports the new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:25-35 — validate(env) → chown → cp prev → stop →
  // install → start → is-active → final version
  assert.equal(await updateCaddy(ctx, [], io), 0);
  const built = calls[2].argv[0] ?? '';
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\nok: Caddy running, version v2.9.0 h1:newbuild\n',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.caddy, 'version'],
      [
        bin.xcaddy,
        'build',
        '--with',
        'github.com/caddy-dns/ovh',
        '--with',
        'github.com/mholt/caddy-l4',
        '--output',
        built,
      ],
      [built, 'list-modules'],
      [built, 'version'],
      [built, 'validate', '--config', ctx.caddyfile],
      [bin.chown, '-R', 'caddy:caddy', ctx.caddyLogDir],
      [bin.cp, bin.caddy, `${bin.caddy}.prev`],
      [bin.systemctl, 'stop', 'caddy'],
      [bin.install, '-m', '755', built, bin.caddy],
      [bin.systemctl, 'start', 'caddy'],
      [bin.systemctl, 'is-active', '--quiet', 'caddy'],
      [bin.caddy, 'version'],
    ],
  );
  // update-caddy.sh:25 — validate gets config.env + ovh.env merged
  const validateEnv = calls[4].options.env as Record<string, string>;
  assert.equal(validateEnv.DOMAIN, 'example.com');
  assert.equal(validateEnv.OVH_ENDPOINT, 'https://api.ovh.test/1.0');
  assert.equal(validateEnv.OVH_APPLICATION_KEY, 'appkey');
  assert.equal(validateEnv.OVH_APPLICATION_SECRET, 'appsecret');
  assert.equal(validateEnv.OVH_CONSUMER_KEY, 'conkey');
});

void test('update-caddy missing ovh module stops before new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({
    listModules: 'http.handlers.layer4\n',
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-caddy.sh:16 — grep -q ovh fails → exit 1 before :18
  assert.equal(await updateCaddy(ctx, [], io), 1);
  assert.equal(errText(err), 'ovh module missing\n');
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 3); // version, build, list-modules
});

void test('update-caddy missing layer4 module stops before new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({
    listModules: 'http.handlers.ovh\nhttp.handlers.foo\n',
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-caddy.sh:17 — ovh passed, layer4 fails
  assert.equal(await updateCaddy(ctx, [], io), 1);
  assert.equal(errText(err), 'layer4 module missing\n');
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 3);
});

void test('update-caddy xcaddy build failure returns its code', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ buildCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:10-13 — set -e: build failure exits with its code
  assert.equal(await updateCaddy(ctx, [], io), 1);
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 2); // version + build
});

void test('update-caddy validate failure stops before the swap', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ validateCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:25 — the inner bash -c's last-command status feeds
  // set -e → exit code, nothing from :26 on
  assert.equal(await updateCaddy(ctx, [], io), 1);
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\n',
  );
  assert.equal(calls.length, 5); // through validate
  assert.ok(
    calls.every(
      (c) =>
        c.argv[0] !== bin.chown &&
        c.argv[0] !== bin.cp &&
        c.argv[0] !== bin.install &&
        c.argv[0] !== bin.systemctl,
    ),
  );
});

void test('update-caddy inactive caddy restores caddy.prev', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ isActiveCode: 3 });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // update-caddy.sh:34-40 — is-active fails → restore + exit 1
  assert.equal(await updateCaddy(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'Caddy failed to start, restoring previous binary\n',
  );
  assert.deepEqual(calls.at(-2)?.argv, [
    bin.install,
    '-m',
    '755',
    `${bin.caddy}.prev`,
    bin.caddy,
  ]);
  assert.deepEqual(calls.at(-1)?.argv, [bin.systemctl, 'start', 'caddy']);
});

void test('update-caddy masked version failures print empty versions', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner({ versionCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:9,35 — $(caddy version) failure is masked by echo;
  // the built binary's :18 probe still answers
  assert.equal(await updateCaddy(ctx, [], io), 0);
  assert.equal(
    outText(out),
    'old version: \nnew version: v2.9.0 h1:newbuild\nok: Caddy running, version \n',
  );
});

void test('update-caddy missing env files → validate env lacks the keys', async () => {
  const { ctx } = makeCtx(); // no configEnv/caddyOvhEnv presets
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io } = makeIo();
  // update-caddy.sh:25 — the inner bash -c has no set -e: validate runs
  // anyway with whatever the files provided (nothing here)
  assert.equal(await updateCaddy(ctx, [], io), 0);
  const validate = calls.find((c) => c.argv[1] === 'validate');
  assert.ok(validate);
  const validateEnv = validate.options.env as Record<string, string>;
  assert.equal(validateEnv.DOMAIN, undefined);
  assert.equal(validateEnv.OVH_ENDPOINT, undefined);
});
