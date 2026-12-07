// Tests for commands/system/wg-psk.ts — usage errors, exact output
// lines, confirmation prompts and exit codes through runMain; the
// rotation logic lives in tests/core/system/wireguard.test.ts.

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { main } from '../../../commands/system/wg-psk.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  FIXTURE_NOW,
  inText,
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;
const NOW_SEC = Math.floor(NOW / 1000);

const PSK_A = `${'A'.repeat(43)}=`;
const PSK_B = `${'B'.repeat(43)}=`;
const PSK_NEW = `${'N'.repeat(43)}=`;

const PEERS = [
  { ip: '10.233.34.2', name: 'alpha', psk: PSK_A, pub: 'pub-alpha' },
  { ip: '10.233.34.3', name: 'beta', psk: PSK_B, pub: 'pub-beta' },
];

const seedWg = (ctx: ServerContext): void => {
  mkdirSync(join(ctx.wireguardDir, 'keys'), { recursive: true });
  mkdirSync(join(ctx.wireguardDir, 'configs'), { recursive: true });
  mkdirSync(ctx.wireguardTransferDir, { recursive: true });
  const blocks = PEERS.map(
    (p) =>
      `### begin ${p.name} ###\n` +
      `PublicKey = ${p.pub}\n` +
      `PresharedKey = ${p.psk}\n` +
      `AllowedIPs = ${p.ip}/32\n` +
      `### end ${p.name} ###`,
  ).join('\n');
  writeFileSync(
    join(ctx.wireguardDir, 'wg0.conf'),
    `[Interface]\nPrivateKey = server-priv\nAddress = 10.233.34.1/24\n\n${blocks}\n`,
  );
  for (const p of PEERS) {
    writeFileSync(
      join(ctx.wireguardDir, 'keys', `${p.name}_psk`),
      `${p.psk}\n`,
    );
    const conf =
      '[Interface]\nPrivateKey = client-priv\n' +
      `Address = ${p.ip}/32\n\n[Peer]\nPublicKey = server-pub\n` +
      `PresharedKey = ${p.psk}\nAllowedIPs = 0.0.0.0/0\n`;
    writeFileSync(join(ctx.wireguardDir, 'configs', `${p.name}.conf`), conf);
    writeFileSync(join(ctx.wireguardTransferDir, `${p.name}.conf`), conf);
  }
};

const wgRunner = (
  opts: {
    handshakes?: Record<string, number>;
    preshared?: Record<string, string>;
  } = {},
) => {
  const calls: string[][] = [];
  const { runner } = makeRunner({
    [programPaths.wg]: (argv) => {
      calls.push([...argv]);
      const sub = argv[1];
      if (sub === 'genpsk') {
        return { stdout: `${PSK_NEW}\n` };
      }
      if (sub === 'set') {
        return {};
      }
      if (sub === 'show' && argv[3] === 'preshared-keys') {
        const map =
          opts.preshared ??
          Object.fromEntries(PEERS.map((p) => [p.pub, p.psk]));
        return {
          stdout: Object.entries(map)
            .map(([k, v]) => `${k}\t${v}\n`)
            .join(''),
        };
      }
      if (sub === 'show' && argv[3] === 'latest-handshakes') {
        return {
          stdout: Object.entries(opts.handshakes ?? {})
            .map(([k, v]) => `${k}\t${v}\n`)
            .join(''),
        };
      }
      return {};
    },
  });
  return { calls, runner };
};

void test('wg-psk without a valid action prints usage, exit 1', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(
    stderrText(err),
    'usage: wg-psk inventory | rotate <peer> | verify <peer> | rollback <peer>\n',
  );
  assert.equal(stdoutText(out), '');
});

void test('wg-psk inventory prints state rows, exit 0', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 10, 'pub-beta': NOW_SEC - 20 },
  }).runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['inventory'], io), 0);
  assert.equal(
    stdoutText(out),
    'peer ip=10.233.34.2 psk ok copy ok handshake 10s\n' +
      'peer ip=10.233.34.3 psk ok copy ok handshake 20s\n',
  );
  assert.equal(stderrText(err), '');
});

void test('wg-psk inventory exits 1 when a peer is unprotected', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner({
    preshared: { 'pub-alpha': PSK_NEW, 'pub-beta': PSK_B },
  }).runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['inventory'], io), 1);
  assert.ok(stdoutText(out).includes('psk different'));
});

void test('wg-psk verify prints the ok line, exit 0', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  mkdirSync(join(ctx.wireguardDir, 'psk-state'), { recursive: true });
  writeFileSync(
    join(ctx.wireguardDir, 'psk-state', 'alpha'),
    `${NOW - 10000}\n`,
  );
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 5 },
  }).runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['verify', '10.233.34.2'], io), 0);
  assert.equal(stdoutText(out), 'verify 10.233.34.2: ok · handshake 5s\n');
  assert.equal(stderrText(err), '');
});

void test('wg-psk rotate declined prints cancelled, exit 1, no wg calls', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  io.stdin = inText('n\n');
  assert.equal(await runMain(main, ctx, ['rotate', '10.233.34.2'], io), 1);
  assert.equal(stdoutText(out), 'cancelled\n');
  assert.equal(stderrText(err), '');
  assert.equal(calls.length, 0);
});

void test('wg-psk rotate on EOF input exits 1 silently', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner().runner;
  const { io, out } = makeIo();
  io.stdin = inText('y'); // partial line, no newline → eof
  assert.equal(await runMain(main, ctx, ['rotate', '10.233.34.2'], io), 1);
  assert.equal(stdoutText(out), '');
});

void test('wg-psk rotate confirmed prints paths, never key material', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { runner } = wgRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  assert.equal(await runMain(main, ctx, ['rotate', '10.233.34.2'], io), 0);
  const text = stdoutText(out);
  assert.ok(text.startsWith('PSK rotated for alpha\n'));
  assert.ok(
    text.includes(
      `client config: ${join(ctx.wireguardTransferDir, 'alpha.conf')}\n`,
    ),
  );
  assert.ok(text.includes('rollback copy: '));
  for (const psk of [PSK_A, PSK_B, PSK_NEW]) {
    assert.equal(text.includes(psk), false);
  }
  assert.equal(stderrText(err), '');
});

void test('wg-psk rotate with an unknown peer fails before the prompt', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  assert.equal(await runMain(main, ctx, ['rotate', 'nosuch'], io), 1);
  assert.equal(stdoutText(out), '');
  assert.ok(stderrText(err).includes('wireguard peer not found'));
  assert.equal(calls.length, 0);
});

void test('wg-psk rollback declined prints cancelled, exit 1', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;
  const { io, out } = makeIo();
  io.stdin = inText('n\n');
  assert.equal(await runMain(main, ctx, ['rollback', 'alpha'], io), 1);
  assert.equal(stdoutText(out), 'cancelled\n');
  assert.equal(calls.length, 0);
});
