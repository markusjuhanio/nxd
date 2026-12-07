// core/system/wireguard.ts — PiVPN WireGuard shared-key inventory,
// rotation, verification and rollback. Secret values stay inside process
// memory and root-only files; command output carries states and paths only.
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { formatAge, parseLeadingNumber } from '../pure/format.ts';
import {
  parseWireGuardShowRows,
  WIREGUARD_ACTIVE_SECONDS,
} from '../pure/wireguard.ts';
import { programPaths } from '../runtime/bin.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { atomicWrite, readIfExists, withFileLock } from '../runtime/fsx.ts';

const PSK_RE = /^[A-Za-z0-9+/]{43}=$/;
const CLIENT_NAME_RE = /^[A-Za-z0-9_@][A-Za-z0-9._@-]*$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const FIELD_RE = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/;
const BEGIN_RE = /^### begin ([^ ]+) ###\s*$/;
const END_RE = /^### end ([^ ]+) ###\s*$/;

export interface WgPeer {
  allowedIps: string[];
  ip: string;
  name: string;
  psk: string | null;
  publicKey: string;
}

interface PeerBlock extends WgPeer {
  end: number;
  pskLine: number;
  publicKeyLine: number;
  start: number;
}

interface ClientConfig {
  psk: string | null;
  pskLine: number;
}

export interface WgInventoryRow {
  copy: 'different' | 'missing' | 'ok';
  handshakeSec: number;
  ip: string;
  name: string;
  psk: 'different' | 'missing' | 'ok';
}

const fail = (message: string): never => {
  throw new NxdError('failed', message);
};

const required = <T>(value: T | null | undefined, message: string): T => {
  if (value === null || value === undefined) {
    throw new NxdError('failed', message);
  }
  return value;
};

const notFound = (message: string): never => {
  throw new NxdError('not-found', message);
};

const usage = (message: string): never => {
  throw new NxdError('usage', message);
};

const wgConfPath = (ctx: ServerContext): string => {
  return join(ctx.wireguardDir, 'wg0.conf');
};

const keyPath = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'keys', `${name}_psk`);
};

const clientPath = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'configs', `${name}.conf`);
};

const transferPath = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardTransferDir, `${name}.conf`);
};

const statePath = (ctx: ServerContext, name: string): string => {
  return join(ctx.wireguardDir, 'psk-state', name);
};

const backupDirPath = (ctx: ServerContext): string => {
  return join(ctx.wireguardDir, 'psk-backups');
};

const lockPath = (ctx: ServerContext): string => {
  return join(ctx.wireguardDir, '.wg-psk.lock');
};

const validIpv4 = (value: string): boolean => {
  const m = IPV4_RE.exec(value);
  if (m === null) {
    return false;
  }
  return m.slice(1).every((part) => Number(part) <= 255);
};

const parseAllowedIps = (value: string): string[] => {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
};

const firstPeerIp = (allowedIps: string[]): string => {
  for (const allowed of allowedIps) {
    const m = /^(\d{1,3}(?:\.\d{1,3}){3})\/32$/.exec(allowed);
    if (m !== null && validIpv4(m[1])) {
      return m[1];
    }
  }
  return fail('wireguard peer has no IPv4 /32 address');
};

const parsePeerBlock = (
  lines: string[],
  start: number,
  end: number,
  name: string,
): PeerBlock => {
  let publicKey: string | null = null;
  let publicKeyLine = -1;
  let psk: string | null = null;
  let pskLine = -1;
  let allowedValue: string | null = null;
  for (let i = start + 1; i < end; i++) {
    const line = lines[i] ?? '';
    const field = FIELD_RE.exec(line);
    if (field === null) {
      continue;
    }
    const key = field[1];
    const value = field[2];
    if (key === 'PublicKey') {
      if (publicKey !== null) {
        fail('wireguard peer has duplicate PublicKey');
      }
      publicKey = value;
      publicKeyLine = i;
    } else if (key === 'PresharedKey') {
      if (psk !== null) {
        fail('wireguard peer has duplicate PresharedKey');
      }
      psk = value;
      pskLine = i;
    } else if (key === 'AllowedIPs') {
      if (allowedValue !== null) {
        fail('wireguard peer has duplicate AllowedIPs');
      }
      allowedValue = value;
    }
  }
  const publicKeyValue = required(publicKey, 'wireguard peer has no PublicKey');
  const allowedValueText = required(
    allowedValue,
    'wireguard peer has no AllowedIPs',
  );
  const allowedIps = parseAllowedIps(allowedValueText);
  return {
    allowedIps,
    end,
    ip: firstPeerIp(allowedIps),
    name,
    psk,
    pskLine,
    publicKey: publicKeyValue,
    publicKeyLine,
    start,
  };
};

const parseServerConfig = (text: string): PeerBlock[] => {
  const lines = text.split('\n');
  const peers: PeerBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const begin = BEGIN_RE.exec(lines[i] ?? '');
    if (begin === null) {
      continue;
    }
    const name = begin[1];
    if (!CLIENT_NAME_RE.test(name)) {
      fail('wireguard peer name is invalid');
    }
    if (peers.some((peer) => peer.name === name)) {
      fail('wireguard peer name is not unique');
    }
    let end = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const marker = END_RE.exec(lines[j] ?? '');
      if (marker !== null) {
        if (marker[1] !== name) {
          fail('wireguard peer block ends with a different name');
        }
        end = j;
        break;
      }
      if (BEGIN_RE.test(lines[j] ?? '')) {
        fail('wireguard peer block is not closed');
      }
    }
    if (end < 0) {
      fail('wireguard peer block is not closed');
    }
    peers.push(parsePeerBlock(lines, i, end, name));
    i = end;
  }
  return peers;
};

const readServerConfig = (ctx: ServerContext): string => {
  return required(
    readIfExists(wgConfPath(ctx)),
    'wireguard server config is missing',
  );
};

const loadPeers = (ctx: ServerContext): PeerBlock[] => {
  return parseServerConfig(readServerConfig(ctx));
};

const parseClientConfig = (text: string): ClientConfig => {
  const lines = text.split('\n');
  let inPeer = false;
  let peerSections = 0;
  let psk: string | null = null;
  let pskLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (trimmed === '[Peer]') {
      peerSections++;
      inPeer = true;
      continue;
    }
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      inPeer = false;
      continue;
    }
    if (!inPeer) {
      continue;
    }
    const field = FIELD_RE.exec(lines[i] ?? '');
    if (field === null || field[1] !== 'PresharedKey') {
      continue;
    }
    if (psk !== null) {
      fail('wireguard client config has duplicate PresharedKey');
    }
    psk = field[2];
    pskLine = i;
  }
  if (peerSections !== 1) {
    fail('wireguard client config has no single [Peer] section');
  }
  return { psk, pskLine };
};

const resolvePeer = (peers: PeerBlock[], ref: string): PeerBlock => {
  if (ref === '') {
    usage('usage: wg-psk <inventory|rotate|verify|rollback> [peer]');
  }
  const named = peers.find((peer) => peer.name === ref);
  if (named !== undefined) {
    if (validIpv4(ref) && named.ip !== ref) {
      fail(`wireguard peer reference is ambiguous: ${ref}`);
    }
    return named;
  }
  if (validIpv4(ref)) {
    const matches = peers.filter((peer) =>
      peer.allowedIps.some((allowed) => allowed === `${ref}/32`),
    );
    if (matches.length === 1) {
      return matches[0] ?? notFound('wireguard peer not found');
    }
    if (matches.length > 1) {
      fail('wireguard peer address is not unique');
    }
  }
  return notFound(`wireguard peer not found: ${ref}`);
};

const wgShow = async (ctx: ServerContext, what: string): Promise<string> => {
  const result = await run([programPaths.wg, 'show', 'wg0', what], {
    allowFail: true,
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  return result.stdout;
};

const runtimeMaps = async (
  ctx: ServerContext,
): Promise<{
  handshakes: Map<string, number>;
  pskByPublicKey: Map<string, string>;
}> => {
  const pskByPublicKey = new Map<string, string>();
  for (const row of parseWireGuardShowRows(
    await wgShow(ctx, 'preshared-keys'),
  )) {
    if (row.value !== '') {
      pskByPublicKey.set(row.key, row.value);
    }
  }
  const handshakes = new Map<string, number>();
  for (const row of parseWireGuardShowRows(
    await wgShow(ctx, 'latest-handshakes'),
  )) {
    const t = parseLeadingNumber(row.value);
    if (t > 0) {
      handshakes.set(row.key, t);
    }
  }
  return { handshakes, pskByPublicKey };
};

const filePsk = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  const value = text.trim();
  return value === '' ? null : value;
};

const clientPsk = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  try {
    return parseClientConfig(text).psk;
  } catch {
    return null;
  }
};

type PskState = 'different' | 'missing' | 'ok';

const keyState = (
  ctx: ServerContext,
  name: string,
  expected: string,
): PskState => {
  const text = readIfExists(keyPath(ctx, name));
  if (text === null) {
    return 'missing';
  }
  return text.trim() === expected ? 'ok' : 'different';
};

const clientState = (path: string, expected: string): PskState => {
  const text = readIfExists(path);
  if (text === null) {
    return 'missing';
  }
  try {
    const psk = parseClientConfig(text).psk;
    if (psk === null) {
      return 'missing';
    }
    return psk === expected ? 'ok' : 'different';
  } catch {
    return 'different';
  }
};

const transferState = (
  ctx: ServerContext,
  name: string,
  expected: string,
): WgInventoryRow['copy'] => {
  const path = transferPath(ctx, name);
  if (!existsSync(path)) {
    return 'missing';
  }
  return clientState(path, expected);
};

const worstState = (states: PskState[]): PskState => {
  if (states.includes('different')) {
    return 'different';
  }
  if (states.includes('missing')) {
    return 'missing';
  }
  return 'ok';
};

export const inventoryPsk = async (
  ctx: ServerContext,
): Promise<{ ok: boolean; rows: WgInventoryRow[] }> => {
  const peers = loadPeers(ctx).sort((a, b) => {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  const runtime = await runtimeMaps(ctx);
  const rows: WgInventoryRow[] = [];
  let ok = true;
  const seenPsks = new Map<string, string>();
  for (const peer of peers) {
    if (peer.psk !== null) {
      const other = seenPsks.get(peer.psk);
      if (other !== undefined && other !== peer.name) {
        fail(`wireguard peers share a PresharedKey: ${peer.name}, ${other}`);
      }
      seenPsks.set(peer.psk, peer.name);
    }
  }

  for (const peer of peers) {
    const expected = peer.psk;
    let psk: WgInventoryRow['psk'] = 'missing';
    let copy: WgInventoryRow['copy'] = 'missing';
    if (expected !== null) {
      const runtimeValue = runtime.pskByPublicKey.get(peer.publicKey) ?? null;
      psk = worstState([
        keyState(ctx, peer.name, expected),
        clientState(clientPath(ctx, peer.name), expected),
        runtimeValue === null
          ? 'missing'
          : runtimeValue === expected
            ? 'ok'
            : 'different',
      ]);
      copy = transferState(ctx, peer.name, expected);
    }
    const handshakeSec = runtime.handshakes.get(peer.publicKey) ?? 0;
    if (psk !== 'ok' || copy === 'different') {
      ok = false;
    }
    rows.push({ copy, handshakeSec, ip: peer.ip, name: peer.name, psk });
  }

  return { ok, rows };
};

export const inventoryLine = (row: WgInventoryRow, nowSec: number): string => {
  const age =
    row.handshakeSec === 0 ? 'never' : formatAge(nowSec - row.handshakeSec);
  return `peer ip=${row.ip} psk ${row.psk} copy ${row.copy} handshake ${age}`;
};

const replacePskLine = (line: string, psk: string): string => {
  return line.replace(/(\bPresharedKey\s*=\s*)\S+/, `$1${psk}`);
};

const updateServerConfig = (
  text: string,
  name: string,
  psk: string,
): string => {
  const peers = parseServerConfig(text);
  const peer = required(
    peers.find((candidate) => candidate.name === name),
    `wireguard peer not found: ${name}`,
  );
  if (peer.pskLine < 0) {
    fail(`wireguard peer has no PresharedKey: ${name}`);
  }
  const lines = text.split('\n');
  lines[peer.pskLine] = replacePskLine(lines[peer.pskLine] ?? '', psk);
  return lines.join('\n');
};

const updateClientConfig = (text: string, psk: string): string => {
  const parsed = parseClientConfig(text);
  if (parsed.pskLine < 0) {
    fail('wireguard client config has no PresharedKey');
  }
  const lines = text.split('\n');
  lines[parsed.pskLine] = replacePskLine(lines[parsed.pskLine] ?? '', psk);
  return lines.join('\n');
};

const writePreserving = (path: string, content: string): void => {
  const st = statSync(path);
  atomicWrite(path, content, st.mode & 0o777);
  chownSync(path, st.uid, st.gid);
};

const writeTransfer = (
  ctx: ServerContext,
  name: string,
  content: string,
): void => {
  const path = transferPath(ctx, name);
  if (!existsSync(path)) {
    const dir = statSync(ctx.wireguardTransferDir);
    atomicWrite(path, content, 0o640);
    chownSync(path, dir.uid, dir.gid);
    return;
  }
  writePreserving(path, content);
};

const writePeerPskFiles = (
  ctx: ServerContext,
  name: string,
  psk: string,
): void => {
  const serverText = readServerConfig(ctx);
  writePreserving(wgConfPath(ctx), updateServerConfig(serverText, name, psk));
  const keyFile = keyPath(ctx, name);
  writePreserving(keyFile, `${psk}\n`);

  const clientFile = clientPath(ctx, name);
  const clientText = required(
    readIfExists(clientFile),
    `wireguard client config is missing: ${clientFile}`,
  );
  const updatedClient = updateClientConfig(clientText, psk);
  writePreserving(clientFile, updatedClient);
  writeTransfer(ctx, name, updatedClient);
};

const genPsk = async (ctx: ServerContext): Promise<string> => {
  const result = await run([programPaths.wg, 'genpsk'], {
    allowFail: true,
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  if (result.code !== 0 || result.signal !== null) {
    fail('wireguard key generation failed');
  }
  const psk = result.stdout.trim();
  if (!PSK_RE.test(psk)) {
    fail('wireguard key generation returned an invalid key');
  }
  return psk;
};

const applyRuntime = async (
  ctx: ServerContext,
  peer: PeerBlock,
  name: string,
): Promise<void> => {
  const result = await run(
    [
      programPaths.wg,
      'set',
      'wg0',
      'peer',
      peer.publicKey,
      'preshared-key',
      keyPath(ctx, name),
    ],
    {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
    },
  );
  if (result.code !== 0 || result.signal !== null) {
    fail('wireguard runtime update failed');
  }
};

const writeCompletion = (ctx: ServerContext, name: string): void => {
  const dir = join(ctx.wireguardDir, 'psk-state');
  mkdirSync(dir, { mode: 0o700, recursive: true });
  chmodSync(dir, 0o700);
  atomicWrite(
    statePath(ctx, name),
    `${ctx.dependencies.nowMilliseconds ?? Date.now()}\n`,
    0o600,
  );
};

const rollbackFilesAndRuntime = async (
  ctx: ServerContext,
  peer: PeerBlock,
  psk: string,
): Promise<string | null> => {
  const problems: string[] = [];
  try {
    writePeerPskFiles(ctx, peer.name, psk);
  } catch (err) {
    problems.push(errorText(err));
  }
  try {
    await applyRuntime(ctx, peer, peer.name);
  } catch (err) {
    problems.push(errorText(err));
  }
  return problems.length === 0 ? null : problems.join('; ');
};

const applyWithRollback = async (
  ctx: ServerContext,
  peer: PeerBlock,
  psk: string,
  previousPsk: string,
): Promise<void> => {
  try {
    writePeerPskFiles(ctx, peer.name, psk);
    await applyRuntime(ctx, peer, peer.name);
    writeCompletion(ctx, peer.name);
  } catch (err) {
    const rollbackProblem = await rollbackFilesAndRuntime(
      ctx,
      peer,
      previousPsk,
    );
    if (rollbackProblem !== null) {
      throw new NxdError(
        'failed',
        `operation failed and rollback failed: ${rollbackProblem}`,
      );
    }
    throw new NxdError('failed', errorText(err));
  }
};

const createBackup = (
  ctx: ServerContext,
  peer: PeerBlock,
  psk: string,
): string => {
  const stamp = String(ctx.dependencies.nowMilliseconds ?? Date.now());
  const dir = join(backupDirPath(ctx), `${stamp}-${peer.ip}`);
  mkdirSync(backupDirPath(ctx), { mode: 0o700, recursive: true });
  chmodSync(backupDirPath(ctx), 0o700);
  mkdirSync(dir, { mode: 0o700 });
  const backupFile = join(dir, `${peer.name}_psk`);
  atomicWrite(backupFile, `${psk}\n`, 0o600);
  return dir;
};

export const rotatePsk = async (
  ctx: ServerContext,
  ref: string,
): Promise<{ backupDir: string; clientPath: string }> => {
  return withFileLock(
    ctx,
    lockPath(ctx),
    { busy: 'another wg-psk command is running', waitMs: 1000 },
    async () => {
      const peer = resolvePeer(loadPeers(ctx), ref);
      const previousPsk = required(
        peer.psk,
        `wireguard peer has no valid PresharedKey: ${peer.name}`,
      );
      if (!PSK_RE.test(previousPsk)) {
        fail(`wireguard peer has no valid PresharedKey: ${peer.name}`);
      }
      const paths = {
        client: clientPath(ctx, peer.name),
        key: keyPath(ctx, peer.name),
        transfer: transferPath(ctx, peer.name),
      };
      const keyValue = filePsk(paths.key);
      const clientValue = clientPsk(paths.client);
      const transferText = readIfExists(paths.transfer);
      const transferValue =
        transferText === null ? null : clientPsk(paths.transfer);
      if (
        keyValue !== peer.psk ||
        clientValue !== peer.psk ||
        (transferText !== null && transferValue !== peer.psk)
      ) {
        fail('wireguard peer files do not match the server config');
      }
      const psk = await genPsk(ctx);
      const backupDir = createBackup(ctx, peer, previousPsk);
      await applyWithRollback(ctx, peer, psk, previousPsk);
      return { backupDir, clientPath: paths.transfer };
    },
  );
};

const latestBackup = (ctx: ServerContext, peer: PeerBlock): string => {
  const root = backupDirPath(ctx);
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    notFound('wireguard rollback copy not found');
  }
  const suffix = `-${peer.ip}`;
  const candidates = names
    .filter((name) => /^\d+-.+$/.test(name) && name.endsWith(suffix))
    .sort((a, b) => {
      const at = Number(a.split('-')[0] ?? 0);
      const bt = Number(b.split('-')[0] ?? 0);
      return bt - at;
    });
  return join(
    root,
    candidates.at(0) ?? notFound('wireguard rollback copy not found'),
  );
};

const rollbackPskValue = (ctx: ServerContext, peer: PeerBlock): string => {
  const dir = latestBackup(ctx, peer);
  const entries = readdirSync(dir);
  const expected = `${peer.name}_psk`;
  if (entries.length !== 1 || entries[0] !== expected) {
    fail('wireguard rollback copy is not clean');
  }
  const psk = required(
    filePsk(join(dir, expected)),
    'wireguard rollback copy has an invalid key',
  );
  if (!PSK_RE.test(psk)) {
    fail('wireguard rollback copy has an invalid key');
  }
  return psk;
};

export const rollbackPsk = async (
  ctx: ServerContext,
  ref: string,
): Promise<{ clientPath: string }> => {
  return withFileLock(
    ctx,
    lockPath(ctx),
    { busy: 'another wg-psk command is running', waitMs: 1000 },
    async () => {
      const peer = resolvePeer(loadPeers(ctx), ref);
      const previousPsk = required(
        peer.psk,
        `wireguard peer has no valid PresharedKey: ${peer.name}`,
      );
      if (!PSK_RE.test(previousPsk)) {
        fail(`wireguard peer has no valid PresharedKey: ${peer.name}`);
      }
      const psk = rollbackPskValue(ctx, peer);
      await applyWithRollback(ctx, peer, psk, previousPsk);
      return { clientPath: transferPath(ctx, peer.name) };
    },
  );
};

export const resolvePskPeer = (
  ctx: ServerContext,
  ref: string,
): { ip: string; name: string } => {
  const peer = resolvePeer(loadPeers(ctx), ref);
  return { ip: peer.ip, name: peer.name };
};

export const verifyPsk = async (
  ctx: ServerContext,
  ref: string,
): Promise<{ ageSec: number; handshakeSec: number; ip: string }> => {
  const peer = resolvePeer(loadPeers(ctx), ref);
  if (peer.psk === null) {
    fail(`wireguard peer has no PresharedKey: ${peer.name}`);
  }
  const runtime = await runtimeMaps(ctx);
  const runtimePsk = runtime.pskByPublicKey.get(peer.publicKey) ?? null;
  if (runtimePsk !== peer.psk) {
    fail(`verify ${peer.ip}: key mismatch`);
  }
  const completionText = readIfExists(statePath(ctx, peer.name));
  const completionMs = Number((completionText ?? '').trim());
  if (!Number.isSafeInteger(completionMs) || completionMs <= 0) {
    fail(`verify ${peer.ip}: no rotation time recorded`);
  }
  const handshakeSec = runtime.handshakes.get(peer.publicKey) ?? 0;
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  if (
    handshakeSec === 0 ||
    nowSec - handshakeSec >= WIREGUARD_ACTIVE_SECONDS ||
    handshakeSec * 1000 <= completionMs
  ) {
    fail(`verify ${peer.ip}: no post-change handshake`);
  }
  return { ageSec: nowSec - handshakeSec, handshakeSec, ip: peer.ip };
};

export const wgPskUsage =
  'usage: wg-psk inventory | rotate <peer> | verify <peer> | rollback <peer>';
