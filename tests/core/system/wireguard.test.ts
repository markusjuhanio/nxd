// Tests for core/system/wireguard.ts — PiVPN PSK inventory, rotation,
// verification and rollback against temp-dir fixtures. All `wg`
// invocations go through the fake runner; fixture keys are fake
// base64-shaped strings, never real secrets.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';

import {
  inventoryPreSharedKeys,
  resolvePreSharedKeyPeer,
  rollbackPreSharedKey,
  rotatePreSharedKey,
  verifyPreSharedKey,
} from '../../../core/system/wireguard.ts';
import {
  FIXTURE_NOW,
  makeCtx,
  makeRunner,
  programPaths,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;
const NOW_SEC = Math.floor(NOW / 1000);

const PSK_A = `${'A'.repeat(43)}=`;
const PSK_B = `${'B'.repeat(43)}=`;
const PSK_NEW = `${'N'.repeat(43)}=`;
const PSK_OTHER = `${'O'.repeat(43)}=`;

interface PeerFx {
  ip: string;
  name: string;
  psk: string;
  pub: string;
}

const PEERS: PeerFx[] = [
  { ip: '10.233.34.2', name: 'alpha', psk: PSK_A, pub: 'pub-alpha' },
  { ip: '10.233.34.3', name: 'beta', psk: PSK_B, pub: 'pub-beta' },
];

const serverConf = (peers: PeerFx[] = PEERS): string => {
  const blocks = peers
    .map(
      (p) =>
        `### begin ${p.name} ###\n` +
        `PublicKey = ${p.pub}\n` +
        `PresharedKey = ${p.psk}\n` +
        `AllowedIPs = ${p.ip}/32\n` +
        `### end ${p.name} ###`,
    )
    .join('\n');
  return (
    '[Interface]\n' +
    'PrivateKey = server-priv\n' +
    'Address = 10.233.34.1/24\n\n' +
    `${blocks}\n`
  );
};

const clientConf = (p: PeerFx, psk: string = p.psk): string => {
  return (
    '[Interface]\n' +
    'PrivateKey = client-priv\n' +
    `Address = ${p.ip}/32\n` +
    'DNS = 1.1.1.1\n\n' +
    '[Peer]\n' +
    'PublicKey = server-pub\n' +
    `PresharedKey = ${psk}\n` +
    'AllowedIPs = 0.0.0.0/0\n' +
    'Endpoint = vpn.example.com:51820\n' +
    'PersistentKeepalive = 25\n'
  );
};

const seedWg = (ctx: ServerContext, transfer = true): void => {
  mkdirSync(join(ctx.wireguardDir, 'keys'), { recursive: true });
  mkdirSync(join(ctx.wireguardDir, 'configs'), { recursive: true });
  mkdirSync(ctx.wireguardTransferDir, { recursive: true });
  writeFileSync(join(ctx.wireguardDir, 'wg0.conf'), serverConf());
  for (const p of PEERS) {
    writeFileSync(
      join(ctx.wireguardDir, 'keys', `${p.name}_psk`),
      `${p.psk}\n`,
    );
    writeFileSync(
      join(ctx.wireguardDir, 'configs', `${p.name}.conf`),
      clientConf(p),
    );
    if (transfer) {
      writeFileSync(
        join(ctx.wireguardTransferDir, `${p.name}.conf`),
        clientConf(p),
      );
    }
  }
};

const seedCustomPeers = (ctx: ServerContext, peers: PeerFx[]): void => {
  mkdirSync(join(ctx.wireguardDir, 'keys'), { recursive: true });
  mkdirSync(join(ctx.wireguardDir, 'configs'), { recursive: true });
  mkdirSync(ctx.wireguardTransferDir, { recursive: true });
  writeFileSync(join(ctx.wireguardDir, 'wg0.conf'), serverConf(peers));
  for (const p of peers) {
    writeFileSync(
      join(ctx.wireguardDir, 'keys', `${p.name}_psk`),
      `${p.psk}\n`,
    );
    writeFileSync(
      join(ctx.wireguardDir, 'configs', `${p.name}.conf`),
      clientConf(p),
    );
    writeFileSync(
      join(ctx.wireguardTransferDir, `${p.name}.conf`),
      clientConf(p),
    );
  }
};

const wgRunner = (
  opts: {
    genpsk?: string;
    handshakes?: Record<string, number>;
    preshared?: Record<string, string>;
    setCodes?: number[];
  } = {},
) => {
  const calls: string[][] = [];
  const setCodes = [...(opts.setCodes ?? [])];
  const { runner } = makeRunner({
    [programPaths.wg]: (argv) => {
      calls.push([...argv]);
      const sub = argv[1];
      if (sub === 'genpsk') {
        return { stdout: `${opts.genpsk ?? PSK_NEW}\n` };
      }
      if (sub === 'set') {
        const code = setCodes.length > 0 ? setCodes.shift() : 0;
        return code === 0 ? {} : { code, stderr: 'wg set failed' };
      }
      if (sub === 'show') {
        const what = argv[3];
        if (what === 'preshared-keys') {
          const map =
            opts.preshared ??
            Object.fromEntries(PEERS.map((p) => [p.pub, p.psk]));
          return {
            stdout: Object.entries(map)
              .map(([k, v]) => `${k}\t${v}\n`)
              .join(''),
          };
        }
        if (what === 'latest-handshakes') {
          return {
            stdout: Object.entries(opts.handshakes ?? {})
              .map(([k, v]) => `${k}\t${v}\n`)
              .join(''),
          };
        }
        return { stdout: '' };
      }
      return {};
    },
  });
  return { calls, runner };
};

const peerPskIn = (text: string, name: string): string => {
  const block = text
    .split(`### begin ${name} ###`)
    .at(1)
    ?.split(`### end ${name} ###`)
    .at(0);
  const m = /PresharedKey\s*=\s*(\S+)/.exec(block ?? '');
  return m?.[1] ?? '';
};

const clientPskIn = (text: string): string => {
  const m = /PresharedKey\s*=\s*(\S+)/.exec(text);
  return m?.[1] ?? '';
};

const keyFile = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'keys', `${name}_psk`);
};
const clientFile = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'configs', `${name}.conf`);
};
const transferFile = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardTransferDir, `${name}.conf`);
};
const stateFile = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'psk-state', name);
};

void test('inventory reports ok rows without exposing key material', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 10, 'pub-beta': NOW_SEC - 20 },
  }).runner;
  const r = await inventoryPreSharedKeys(ctx);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.rows.map((row) => [row.name, row.preSharedKeyState, row.clientCopyState]),
    [
      ['alpha', 'ok', 'ok'],
      ['beta', 'ok', 'ok'],
    ],
  );
  const serialized = JSON.stringify(r.rows);
  for (const psk of [PSK_A, PSK_B, PSK_NEW, PSK_OTHER]) {
    assert.equal(serialized.includes(psk), false);
  }
});

void test('inventory flags a runtime key mismatch and exits not-ok', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 10 },
    preshared: { 'pub-alpha': PSK_OTHER, 'pub-beta': PSK_B },
  }).runner;
  const r = await inventoryPreSharedKeys(ctx);
  assert.equal(r.ok, false);
  assert.equal(r.rows[0]?.preSharedKeyState, 'different');
  assert.equal(r.rows[1]?.preSharedKeyState, 'ok');
});

void test('inventory fails when two peers share a PresharedKey', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const confPath = join(ctx.wireguardDir, 'wg0.conf');
  writeFileSync(
    confPath,
    readFileSync(confPath, 'utf8').replace(
      `PresharedKey = ${PSK_B}`,
      `PresharedKey = ${PSK_A}`,
    ),
  );
  ctx.dependencies.runner = wgRunner().runner;
  await assert.rejects(inventoryPreSharedKeys(ctx), /share a PresharedKey/);
});

void test('inventory accepts PiVPN names with dots and at-signs', async () => {
  const { ctx } = makeCtx({}, NOW);
  const p = {
    ip: '10.233.34.2',
    name: 'user@phone.home',
    psk: PSK_A,
    pub: 'pub-x',
  };
  seedCustomPeers(ctx, [p]);
  ctx.dependencies.runner = wgRunner({ preshared: { 'pub-x': PSK_A } }).runner;
  const r = await inventoryPreSharedKeys(ctx);
  assert.equal(r.ok, true);
  assert.equal(r.rows[0]?.name, 'user@phone.home');
});

void test('inventory accepts PiVPN names starting with _ or @', async () => {
  const { ctx } = makeCtx({}, NOW);
  const peers: PeerFx[] = [
    { ip: '10.233.34.2', name: '_phone', psk: PSK_A, pub: 'pub-a' },
    { ip: '10.233.34.3', name: '@tablet', psk: PSK_B, pub: 'pub-b' },
  ];
  seedCustomPeers(ctx, peers);
  ctx.dependencies.runner = wgRunner({
    preshared: { 'pub-a': PSK_A, 'pub-b': PSK_B },
  }).runner;
  const r = await inventoryPreSharedKeys(ctx);
  assert.equal(r.ok, true);
  assert.deepEqual(r.rows.map((row) => row.name).sort(), ['@tablet', '_phone']);
});

void test('an IP-shaped peer name cannot shadow the address owner', () => {
  const { ctx } = makeCtx({}, NOW);
  const peers: PeerFx[] = [
    { ip: '10.233.34.2', name: 'alpha', psk: PSK_A, pub: 'pub-alpha' },
    { ip: '10.233.34.9', name: '10.233.34.2', psk: PSK_B, pub: 'pub-ip' },
  ];
  seedCustomPeers(ctx, peers);
  ctx.dependencies.runner = wgRunner().runner;
  assert.throws(() => resolvePreSharedKeyPeer(ctx, '10.233.34.2'), /ambiguous/);
  assert.equal(resolvePreSharedKeyPeer(ctx, 'alpha').name, 'alpha');
  assert.equal(resolvePreSharedKeyPeer(ctx, '10.233.34.9').name, '10.233.34.2');
});

void test('inventory reports a missing transfer copy without failing', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx, false);
  ctx.dependencies.runner = wgRunner({}).runner;
  const r = await inventoryPreSharedKeys(ctx);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.rows.map((row) => row.clientCopyState),
    ['missing', 'missing'],
  );
});

void test('rotate rewrites every copy, records completion, calls wg set', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;

  const r = await rotatePreSharedKey(ctx, '10.233.34.2');
  assert.equal(r.clientPath, transferFile(ctx, 'alpha'));
  assert.ok(basename(r.backupDir).endsWith('-10.233.34.2'));

  const conf = readFileSync(join(ctx.wireguardDir, 'wg0.conf'), 'utf8');
  assert.equal(peerPskIn(conf, 'alpha'), PSK_NEW);
  assert.equal(peerPskIn(conf, 'beta'), PSK_B);
  assert.equal(readFileSync(keyFile(ctx, 'alpha'), 'utf8').trim(), PSK_NEW);
  assert.equal(readFileSync(keyFile(ctx, 'beta'), 'utf8').trim(), PSK_B);
  assert.equal(
    clientPskIn(readFileSync(clientFile(ctx, 'alpha'), 'utf8')),
    PSK_NEW,
  );
  assert.equal(
    clientPskIn(readFileSync(transferFile(ctx, 'alpha'), 'utf8')),
    PSK_NEW,
  );

  const backupEntries = readdirSync(r.backupDir);
  assert.deepEqual(backupEntries, ['alpha_psk']);
  assert.equal(
    readFileSync(join(r.backupDir, 'alpha_psk'), 'utf8').trim(),
    PSK_A,
  );
  assert.equal(statSync(r.backupDir).mode & 0o777, 0o700);
  assert.equal(statSync(join(r.backupDir, 'alpha_psk')).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(stateFile(ctx, 'alpha'), 'utf8').trim(),
    String(NOW),
  );

  const setCall = calls.find((argv) => argv[1] === 'set');
  assert.deepEqual(setCall, [
    programPaths.wg,
    'set',
    'wg0',
    'peer',
    'pub-alpha',
    'preshared-key',
    keyFile(ctx, 'alpha'),
  ]);
  const argvText = calls.map((argv) => argv.join(' ')).join('\n');
  for (const psk of [PSK_A, PSK_B, PSK_NEW, PSK_OTHER]) {
    assert.equal(argvText.includes(psk), false);
  }
});

void test('rotate accepts a peer name and creates a missing transfer copy', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx, false);
  ctx.dependencies.runner = wgRunner().runner;
  const r = await rotatePreSharedKey(ctx, 'alpha');
  assert.ok(existsSync(transferFile(ctx, 'alpha')));
  assert.equal(statSync(transferFile(ctx, 'alpha')).mode & 0o777, 0o640);
  assert.equal(
    clientPskIn(readFileSync(transferFile(ctx, 'alpha'), 'utf8')),
    PSK_NEW,
  );
  assert.equal(r.clientPath, transferFile(ctx, 'alpha'));
});

void test('rotate runtime failure restores the old key everywhere', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  // first wg set fails, the rollback wg set succeeds
  ctx.dependencies.runner = wgRunner({ setCodes: [1, 0] }).runner;
  await assert.rejects(
    rotatePreSharedKey(ctx, 'alpha'),
    /runtime update failed/,
  );

  const conf = readFileSync(join(ctx.wireguardDir, 'wg0.conf'), 'utf8');
  assert.equal(peerPskIn(conf, 'alpha'), PSK_A);
  assert.equal(readFileSync(keyFile(ctx, 'alpha'), 'utf8').trim(), PSK_A);
  assert.equal(
    clientPskIn(readFileSync(clientFile(ctx, 'alpha'), 'utf8')),
    PSK_A,
  );
  assert.equal(
    clientPskIn(readFileSync(transferFile(ctx, 'alpha'), 'utf8')),
    PSK_A,
  );
  assert.equal(existsSync(stateFile(ctx, 'alpha')), false);
});

void test('rotate refuses when stored copies disagree with the config', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  writeFileSync(keyFile(ctx, 'alpha'), `${PSK_OTHER}\n`);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;
  await assert.rejects(rotatePreSharedKey(ctx, 'alpha'), /do not match/);
  assert.equal(
    calls.some((argv) => argv[1] === 'genpsk'),
    false,
  );
});

void test('rotate refuses a peer without a PresharedKey', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const conf = readFileSync(join(ctx.wireguardDir, 'wg0.conf'), 'utf8');
  writeFileSync(
    join(ctx.wireguardDir, 'wg0.conf'),
    conf.replace(`PresharedKey = ${PSK_A}\n`, ''),
  );
  ctx.dependencies.runner = wgRunner().runner;
  await assert.rejects(
    rotatePreSharedKey(ctx, 'alpha'),
    /no valid PresharedKey/,
  );
});

void test('rollback restores the newest backup and applies it', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  const { calls, runner } = wgRunner();
  ctx.dependencies.runner = runner;

  await rotatePreSharedKey(ctx, 'alpha');
  assert.equal(
    clientPskIn(readFileSync(transferFile(ctx, 'alpha'), 'utf8')),
    PSK_NEW,
  );

  const r = await rollbackPreSharedKey(ctx, 'alpha');
  assert.equal(r.clientPath, transferFile(ctx, 'alpha'));
  const conf = readFileSync(join(ctx.wireguardDir, 'wg0.conf'), 'utf8');
  assert.equal(peerPskIn(conf, 'alpha'), PSK_A);
  assert.equal(readFileSync(keyFile(ctx, 'alpha'), 'utf8').trim(), PSK_A);
  assert.equal(
    clientPskIn(readFileSync(transferFile(ctx, 'alpha'), 'utf8')),
    PSK_A,
  );
  assert.equal(
    readFileSync(stateFile(ctx, 'alpha'), 'utf8').trim(),
    String(NOW),
  );
  const setCalls = calls.filter((argv) => argv[1] === 'set');
  assert.equal(setCalls.length, 2); // rotate + rollback
});

void test('rollback without a backup copy is not-found', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner().runner;
  await assert.rejects(
    rollbackPreSharedKey(ctx, 'alpha'),
    /rollback copy not found/,
  );
});

void test('rollback refuses a corrupt backup copy', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner().runner;
  const dir = join(ctx.wireguardDir, 'psk-backups', `${NOW}-10.233.34.2`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'alpha_psk'), 'not-a-key\nsecond line\n');
  await assert.rejects(rollbackPreSharedKey(ctx, 'alpha'), /invalid key/);
  const conf = readFileSync(join(ctx.wireguardDir, 'wg0.conf'), 'utf8');
  assert.equal(peerPskIn(conf, 'alpha'), PSK_A);
});

void test('rollback refuses a backup copy with the wrong file name', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner().runner;
  const dir = join(ctx.wireguardDir, 'psk-backups', `${NOW}-10.233.34.2`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'other_psk'), `${PSK_A}\n`);
  await assert.rejects(rollbackPreSharedKey(ctx, 'alpha'), /not clean/);
});

void test('verify passes on a post-change fresh handshake', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  mkdirSync(join(ctx.wireguardDir, 'psk-state'), { recursive: true });
  writeFileSync(stateFile(ctx, 'alpha'), `${NOW - 10000}\n`);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 5 },
  }).runner;
  const r = await verifyPreSharedKey(ctx, '10.233.34.2');
  assert.equal(r.ipAddress, '10.233.34.2');
  assert.equal(r.handshakeSeconds, NOW_SEC - 5);
  assert.equal(r.ageSeconds, 5);
});

void test('verify fails without a recorded rotation time', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 5 },
  }).runner;
  await assert.rejects(
    verifyPreSharedKey(ctx, 'alpha'),
    /no rotation time recorded/,
  );
});

void test('verify fails on a pre-change handshake', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  mkdirSync(join(ctx.wireguardDir, 'psk-state'), { recursive: true });
  writeFileSync(stateFile(ctx, 'alpha'), `${NOW - 1000}\n`);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 30 },
  }).runner;
  await assert.rejects(
    verifyPreSharedKey(ctx, 'alpha'),
    /no post-change handshake/,
  );
});

void test('verify fails on a stale handshake', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  mkdirSync(join(ctx.wireguardDir, 'psk-state'), { recursive: true });
  writeFileSync(stateFile(ctx, 'alpha'), `${NOW - 500000}\n`);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 400 },
  }).runner;
  await assert.rejects(
    verifyPreSharedKey(ctx, 'alpha'),
    /no post-change handshake/,
  );
});

void test('verify fails on a runtime key mismatch', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  mkdirSync(join(ctx.wireguardDir, 'psk-state'), { recursive: true });
  writeFileSync(stateFile(ctx, 'alpha'), `${NOW - 10000}\n`);
  ctx.dependencies.runner = wgRunner({
    handshakes: { 'pub-alpha': NOW_SEC - 5 },
    preshared: { 'pub-alpha': PSK_OTHER, 'pub-beta': PSK_B },
  }).runner;
  await assert.rejects(verifyPreSharedKey(ctx, 'alpha'), /key mismatch/);
});

void test('rotate and rollback run under the wireguard file lock', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  writeFileSync(join(ctx.wireguardDir, '.wg-psk.lock'), `${process.pid}\n`);
  ctx.dependencies.runner = wgRunner().runner;
  await assert.rejects(
    rotatePreSharedKey(ctx, 'alpha'),
    /another wg-psk command is running/,
  );
  await assert.rejects(
    rollbackPreSharedKey(ctx, 'alpha'),
    /another wg-psk command is running/,
  );
});

void test('unknown peer references are not-found', async () => {
  const { ctx } = makeCtx({}, NOW);
  seedWg(ctx);
  ctx.dependencies.runner = wgRunner().runner;
  await assert.rejects(verifyPreSharedKey(ctx, '10.233.34.9'), /not found/);
  await assert.rejects(verifyPreSharedKey(ctx, 'nosuchname'), /not found/);
});
