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

import {
  compareStrings,
  formatAge,
  parseLeadingNumber,
} from '../pure/format.ts';
import {
  parseWireGuardShowRows,
  WIREGUARD_ACTIVE_SECONDS,
} from '../pure/wireguard.ts';
import { programPaths } from '../runtime/bin.ts';
import { errorText, NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import { atomicWrite, readIfExists, withFileLock } from '../runtime/fsx.ts';

const PRESHARED_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;
const CLIENT_NAME_PATTERN = /^[A-Za-z0-9_@][A-Za-z0-9._@-]*$/;
const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const FIELD_PATTERN = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/;
const PEER_BEGIN_PATTERN = /^### begin ([^ ]+) ###\s*$/;
const PEER_END_PATTERN = /^### end ([^ ]+) ###\s*$/;

export interface WireGuardPeer {
  allowedIpAddresses: string[];
  ipAddress: string;
  name: string;
  preSharedKey: string | null;
  publicKey: string;
}

interface PeerBlock extends WireGuardPeer {
  end: number;
  preSharedKeyLine: number;
  publicKeyLine: number;
  start: number;
}

interface ClientConfig {
  preSharedKey: string | null;
  preSharedKeyLine: number;
}

export interface WireGuardInventoryRow {
  clientCopyState: 'different' | 'missing' | 'ok';
  handshakeSeconds: number;
  ipAddress: string;
  name: string;
  preSharedKeyState: 'different' | 'missing' | 'ok';
}

const serverConfigPath = (context: ServerContext): string => {
  return join(context.wireguardDir, 'wg0.conf');
};

const keyPath = (context: ServerContext, name: string): string => {
  return join(context.wireguardDir, 'keys', `${name}_psk`);
};

const clientPath = (context: ServerContext, name: string): string => {
  return join(context.wireguardDir, 'configs', `${name}.conf`);
};

const transferPath = (context: ServerContext, name: string): string => {
  return join(context.wireguardTransferDir, `${name}.conf`);
};

const statePath = (context: ServerContext, name: string): string => {
  return join(context.wireguardDir, 'psk-state', name);
};

const backupDirPath = (context: ServerContext): string => {
  return join(context.wireguardDir, 'psk-backups');
};

const lockPath = (context: ServerContext): string => {
  return join(context.wireguardDir, '.wg-psk.lock');
};

const isValidIpv4Address = (value: string): boolean => {
  const match = IPV4_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  return match.slice(1).every((part) => Number(part) <= 255);
};

const parseAllowedIps = (value: string): string[] => {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
};

const firstPeerIpAddress = (allowedIpAddresses: string[]): string => {
  for (const allowed of allowedIpAddresses) {
    const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/32$/.exec(allowed);
    if (match !== null && isValidIpv4Address(match[1])) {
      return match[1];
    }
  }
  throw new NxdError('failed', 'wireguard peer has no IPv4 /32 address');
};

const TRACKED_PEER_FIELDS = new Set([
  'AllowedIPs',
  'PresharedKey',
  'PublicKey',
]);

const parsePeerBlock = (
  lines: string[],
  start: number,
  end: number,
  name: string,
): PeerBlock => {
  const parsedFields = new Map<string, { line: number; value: string }>();
  for (let lineIndex = start + 1; lineIndex < end; lineIndex++) {
    const field = FIELD_PATTERN.exec(lines[lineIndex] ?? '');
    if (field === null || !TRACKED_PEER_FIELDS.has(field[1])) {
      continue;
    }
    const key = field[1];
    if (parsedFields.has(key)) {
      throw new NxdError('failed', `wireguard peer has duplicate ${key}`);
    }
    parsedFields.set(key, { line: lineIndex, value: field[2] });
  }

  const publicKeyField = parsedFields.get('PublicKey');
  if (publicKeyField === undefined) {
    throw new NxdError('failed', 'wireguard peer has no PublicKey');
  }
  const allowedField = parsedFields.get('AllowedIPs');
  if (allowedField === undefined) {
    throw new NxdError('failed', 'wireguard peer has no AllowedIPs');
  }

  const preSharedKeyField = parsedFields.get('PresharedKey');
  const allowedIpAddresses = parseAllowedIps(allowedField.value);
  return {
    allowedIpAddresses,
    end,
    ipAddress: firstPeerIpAddress(allowedIpAddresses),
    name,
    preSharedKey: preSharedKeyField?.value ?? null,
    preSharedKeyLine: preSharedKeyField?.line ?? -1,
    publicKey: publicKeyField.value,
    publicKeyLine: publicKeyField.line,
    start,
  };
};

const findPeerBlockEnd = (
  lines: string[],
  startIndex: number,
  name: string,
): number => {
  for (let endIndex = startIndex + 1; endIndex < lines.length; endIndex++) {
    const line = lines[endIndex] ?? '';
    if (PEER_BEGIN_PATTERN.test(line)) {
      throw new NxdError('failed', 'wireguard peer block is not closed');
    }
    const marker = PEER_END_PATTERN.exec(line);
    if (marker === null) {
      continue;
    }
    if (marker[1] !== name) {
      throw new NxdError(
        'failed',
        'wireguard peer block ends with a different name',
      );
    }
    return endIndex;
  }
  throw new NxdError('failed', 'wireguard peer block is not closed');
};

const parseServerConfig = (text: string): PeerBlock[] => {
  const lines = text.split('\n');
  const peers: PeerBlock[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const begin = PEER_BEGIN_PATTERN.exec(lines[lineIndex] ?? '');
    if (begin === null) {
      continue;
    }
    const name = begin[1];
    if (!CLIENT_NAME_PATTERN.test(name)) {
      throw new NxdError('failed', 'wireguard peer name is invalid');
    }
    if (peers.some((peer) => peer.name === name)) {
      throw new NxdError('failed', 'wireguard peer name is not unique');
    }
    const end = findPeerBlockEnd(lines, lineIndex, name);
    peers.push(parsePeerBlock(lines, lineIndex, end, name));
    lineIndex = end;
  }
  return peers;
};

const readServerConfig = (context: ServerContext): string => {
  const configText = readIfExists(serverConfigPath(context));
  if (configText === null) {
    throw new NxdError('failed', 'wireguard server config is missing');
  }
  return configText;
};

const readPeerBlocks = (context: ServerContext): PeerBlock[] => {
  return parseServerConfig(readServerConfig(context));
};

const parseClientConfig = (text: string): ClientConfig => {
  const lines = text.split('\n');
  let inPeer = false;
  let peerSections = 0;
  let preSharedKey: string | null = null;
  let preSharedKeyLine = -1;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const trimmed = (lines[lineIndex] ?? '').trim();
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
    const field = FIELD_PATTERN.exec(lines[lineIndex] ?? '');
    if (field === null || field[1] !== 'PresharedKey') {
      continue;
    }
    if (preSharedKey !== null) {
      throw new NxdError(
        'failed',
        'wireguard client config has duplicate PresharedKey',
      );
    }
    preSharedKey = field[2];
    preSharedKeyLine = lineIndex;
  }
  if (peerSections !== 1) {
    throw new NxdError(
      'failed',
      'wireguard client config has no single [Peer] section',
    );
  }
  return { preSharedKey, preSharedKeyLine };
};

const resolvePeer = (peers: PeerBlock[], peerReference: string): PeerBlock => {
  if (peerReference === '') {
    throw new NxdError(
      'usage',
      'usage: wg-psk <inventory|rotate|verify|rollback> [peer]',
    );
  }
  const named = peers.find((peer) => peer.name === peerReference);
  if (named !== undefined) {
    if (
      isValidIpv4Address(peerReference) &&
      named.ipAddress !== peerReference
    ) {
      throw new NxdError(
        'failed',
        `wireguard peer reference is ambiguous: ${peerReference}`,
      );
    }
    return named;
  }
  if (isValidIpv4Address(peerReference)) {
    const matches = peers.filter((peer) =>
      peer.allowedIpAddresses.some(
        (allowed) => allowed === `${peerReference}/32`,
      ),
    );
    if (matches.length === 1) {
      return matches[0];
    }
    if (matches.length > 1) {
      throw new NxdError('failed', 'wireguard peer address is not unique');
    }
  }
  throw new NxdError('not-found', `wireguard peer not found: ${peerReference}`);
};

const resolvePeerWithPreviousKey = (
  context: ServerContext,
  peerReference: string,
): { peer: PeerBlock; previousPreSharedKey: string } => {
  const peer = resolvePeer(readPeerBlocks(context), peerReference);
  if (
    peer.preSharedKey === null ||
    !PRESHARED_KEY_PATTERN.test(peer.preSharedKey)
  ) {
    throw new NxdError(
      'failed',
      `wireguard peer has no valid PresharedKey: ${peer.name}`,
    );
  }
  return { peer, previousPreSharedKey: peer.preSharedKey };
};

const readWireGuardShowOutput = async (
  context: ServerContext,
  what: string,
): Promise<string> => {
  const result = await run([programPaths.wg, 'show', 'wg0', what], {
    allowFail: true,
    runner: context.dependencies.runner,
    stderr: 'ignore',
  });
  return result.stdout;
};

const readRuntimeKeyStates = async (
  context: ServerContext,
): Promise<{
  handshakes: Map<string, number>;
  pskByPublicKey: Map<string, string>;
}> => {
  const pskByPublicKey = new Map<string, string>();
  for (const row of parseWireGuardShowRows(
    await readWireGuardShowOutput(context, 'preshared-keys'),
  )) {
    if (row.value !== '') {
      pskByPublicKey.set(row.key, row.value);
    }
  }
  const handshakes = new Map<string, number>();
  for (const row of parseWireGuardShowRows(
    await readWireGuardShowOutput(context, 'latest-handshakes'),
  )) {
    const handshakeSeconds = parseLeadingNumber(row.value);
    if (handshakeSeconds > 0) {
      handshakes.set(row.key, handshakeSeconds);
    }
  }
  return { handshakes, pskByPublicKey };
};

const readKeyFilePreSharedKey = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  const value = text.trim();
  if (value === '') {
    return null;
  }
  return value;
};

const readClientPreSharedKey = (path: string): string | null => {
  const text = readIfExists(path);
  if (text === null) {
    return null;
  }
  try {
    return parseClientConfig(text).preSharedKey;
  } catch {
    return null;
  }
};

type PreSharedKeyState = 'different' | 'missing' | 'ok';

const keyFileState = (
  context: ServerContext,
  name: string,
  expected: string,
): PreSharedKeyState => {
  const text = readIfExists(keyPath(context, name));
  if (text === null) {
    return 'missing';
  }
  if (text.trim() === expected) {
    return 'ok';
  }
  return 'different';
};

const clientConfigState = (
  path: string,
  expected: string,
): PreSharedKeyState => {
  const text = readIfExists(path);
  if (text === null) {
    return 'missing';
  }
  let preSharedKey: string | null;
  try {
    preSharedKey = parseClientConfig(text).preSharedKey;
  } catch {
    return 'different';
  }
  if (preSharedKey === null) {
    return 'missing';
  }
  return preSharedKey === expected ? 'ok' : 'different';
};

const transferConfigState = (
  context: ServerContext,
  name: string,
  expected: string,
): WireGuardInventoryRow['clientCopyState'] => {
  const path = transferPath(context, name);
  if (!existsSync(path)) {
    return 'missing';
  }
  return clientConfigState(path, expected);
};

const worstPreSharedKeyState = (
  states: PreSharedKeyState[],
): PreSharedKeyState => {
  if (states.includes('different')) {
    return 'different';
  }
  if (states.includes('missing')) {
    return 'missing';
  }
  return 'ok';
};

const evaluatePeerInventoryRow = (
  context: ServerContext,
  peer: PeerBlock,
  runtime: {
    handshakes: Map<string, number>;
    pskByPublicKey: Map<string, string>;
  },
): WireGuardInventoryRow => {
  const handshakeSeconds = runtime.handshakes.get(peer.publicKey) ?? 0;
  const expected = peer.preSharedKey;
  if (expected === null) {
    return {
      clientCopyState: 'missing',
      handshakeSeconds,
      ipAddress: peer.ipAddress,
      name: peer.name,
      preSharedKeyState: 'missing',
    };
  }

  const runtimeValue = runtime.pskByPublicKey.get(peer.publicKey) ?? null;
  let runtimeState: PreSharedKeyState;
  if (runtimeValue === null) {
    runtimeState = 'missing';
  } else if (runtimeValue === expected) {
    runtimeState = 'ok';
  } else {
    runtimeState = 'different';
  }

  return {
    clientCopyState: transferConfigState(context, peer.name, expected),
    handshakeSeconds,
    ipAddress: peer.ipAddress,
    name: peer.name,
    preSharedKeyState: worstPreSharedKeyState([
      keyFileState(context, peer.name, expected),
      clientConfigState(clientPath(context, peer.name), expected),
      runtimeState,
    ]),
  };
};

export const inventoryPreSharedKeys = async (
  context: ServerContext,
): Promise<{ ok: boolean; rows: WireGuardInventoryRow[] }> => {
  const peers = readPeerBlocks(context).sort((first, second) =>
    compareStrings(first.name, second.name),
  );
  const runtime = await readRuntimeKeyStates(context);
  const seenPreSharedKeys = new Map<string, string>();
  for (const peer of peers) {
    if (peer.preSharedKey === null) {
      continue;
    }
    const other = seenPreSharedKeys.get(peer.preSharedKey);
    if (other !== undefined && other !== peer.name) {
      throw new NxdError(
        'failed',
        `wireguard peers share a PresharedKey: ${peer.name}, ${other}`,
      );
    }
    seenPreSharedKeys.set(peer.preSharedKey, peer.name);
  }

  const rows: WireGuardInventoryRow[] = [];
  let ok = true;
  for (const peer of peers) {
    const row = evaluatePeerInventoryRow(context, peer, runtime);
    if (row.preSharedKeyState !== 'ok' || row.clientCopyState === 'different') {
      ok = false;
    }
    rows.push(row);
  }

  return { ok, rows };
};

export const formatInventoryLine = (
  row: WireGuardInventoryRow,
  nowSeconds: number,
): string => {
  const age =
    row.handshakeSeconds === 0
      ? 'never'
      : formatAge(nowSeconds - row.handshakeSeconds);
  return `peer ip=${row.ipAddress} psk ${row.preSharedKeyState} copy ${row.clientCopyState} handshake ${age}`;
};

const replacePreSharedKeyLine = (
  line: string,
  preSharedKey: string,
): string => {
  return line.replace(/(\bPresharedKey\s*=\s*)\S+/, `$1${preSharedKey}`);
};

const updateServerConfig = (
  text: string,
  name: string,
  preSharedKey: string,
): string => {
  const peers = parseServerConfig(text);
  const peer = peers.find((candidate) => candidate.name === name);
  if (peer === undefined) {
    throw new NxdError('failed', `wireguard peer not found: ${name}`);
  }
  if (peer.preSharedKeyLine < 0) {
    throw new NxdError('failed', `wireguard peer has no PresharedKey: ${name}`);
  }
  const lines = text.split('\n');
  lines[peer.preSharedKeyLine] = replacePreSharedKeyLine(
    lines[peer.preSharedKeyLine] ?? '',
    preSharedKey,
  );
  return lines.join('\n');
};

const updateClientConfig = (text: string, preSharedKey: string): string => {
  const parsed = parseClientConfig(text);
  if (parsed.preSharedKeyLine < 0) {
    throw new NxdError('failed', 'wireguard client config has no PresharedKey');
  }
  const lines = text.split('\n');
  lines[parsed.preSharedKeyLine] = replacePreSharedKeyLine(
    lines[parsed.preSharedKeyLine] ?? '',
    preSharedKey,
  );
  return lines.join('\n');
};

const writeFilePreservingMetadata = (path: string, content: string): void => {
  const fileMetadata = statSync(path);
  atomicWrite(path, content, fileMetadata.mode & 0o777);
  chownSync(path, fileMetadata.uid, fileMetadata.gid);
};

const writeTransferConfig = (
  context: ServerContext,
  name: string,
  content: string,
): void => {
  const path = transferPath(context, name);
  if (!existsSync(path)) {
    const dir = statSync(context.wireguardTransferDir);
    atomicWrite(path, content, 0o640);
    chownSync(path, dir.uid, dir.gid);
    return;
  }
  writeFilePreservingMetadata(path, content);
};

const writePeerPreSharedKeyFiles = (
  context: ServerContext,
  name: string,
  preSharedKey: string,
): void => {
  const serverText = readServerConfig(context);
  writeFilePreservingMetadata(
    serverConfigPath(context),
    updateServerConfig(serverText, name, preSharedKey),
  );
  const keyFile = keyPath(context, name);
  writeFilePreservingMetadata(keyFile, `${preSharedKey}\n`);

  const clientFile = clientPath(context, name);
  const clientText = readIfExists(clientFile);
  if (clientText === null) {
    throw new NxdError(
      'failed',
      `wireguard client config is missing: ${clientFile}`,
    );
  }
  const updatedClient = updateClientConfig(clientText, preSharedKey);
  writeFilePreservingMetadata(clientFile, updatedClient);
  writeTransferConfig(context, name, updatedClient);
};

const generatePreSharedKey = async (
  context: ServerContext,
): Promise<string> => {
  const result = await run([programPaths.wg, 'genpsk'], {
    allowFail: true,
    runner: context.dependencies.runner,
    stderr: 'ignore',
  });
  if (result.code !== 0 || result.signal !== null) {
    throw new NxdError('failed', 'wireguard key generation failed');
  }
  const preSharedKey = result.stdout.trim();
  if (!PRESHARED_KEY_PATTERN.test(preSharedKey)) {
    throw new NxdError(
      'failed',
      'wireguard key generation returned an invalid key',
    );
  }
  return preSharedKey;
};

const applyRuntimePreSharedKey = async (
  context: ServerContext,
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
      keyPath(context, name),
    ],
    {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'ignore',
    },
  );
  if (result.code !== 0 || result.signal !== null) {
    throw new NxdError('failed', 'wireguard runtime update failed');
  }
};

const writeCompletion = (context: ServerContext, name: string): void => {
  const dir = join(context.wireguardDir, 'psk-state');
  mkdirSync(dir, { mode: 0o700, recursive: true });
  chmodSync(dir, 0o700);
  atomicWrite(
    statePath(context, name),
    `${context.dependencies.nowMilliseconds ?? Date.now()}\n`,
    0o600,
  );
};

// restore the previous key to files and runtime; returns a joined list of
// problems, or null when the rollback is clean
const rollbackPreSharedKeyFilesAndRuntime = async (
  context: ServerContext,
  peer: PeerBlock,
  preSharedKey: string,
): Promise<string | null> => {
  const problems: string[] = [];
  try {
    writePeerPreSharedKeyFiles(context, peer.name, preSharedKey);
  } catch (err) {
    problems.push(errorText(err));
  }
  try {
    await applyRuntimePreSharedKey(context, peer, peer.name);
  } catch (err) {
    problems.push(errorText(err));
  }
  if (problems.length === 0) {
    return null;
  }
  return problems.join('; ');
};

// write the new key everywhere, then roll back to the previous key when
// any step fails — a half-rotated peer would leave the client unable to
// connect
const applyPreSharedKeyWithRollback = async (
  context: ServerContext,
  peer: PeerBlock,
  preSharedKey: string,
  previousPreSharedKey: string,
): Promise<void> => {
  try {
    writePeerPreSharedKeyFiles(context, peer.name, preSharedKey);
    await applyRuntimePreSharedKey(context, peer, peer.name);
    writeCompletion(context, peer.name);
  } catch (err) {
    const rollbackProblem = await rollbackPreSharedKeyFilesAndRuntime(
      context,
      peer,
      previousPreSharedKey,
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

const createPreSharedKeyBackup = (
  context: ServerContext,
  peer: PeerBlock,
  preSharedKey: string,
): string => {
  const stamp = String(context.dependencies.nowMilliseconds ?? Date.now());
  const dir = join(backupDirPath(context), `${stamp}-${peer.ipAddress}`);
  mkdirSync(backupDirPath(context), { mode: 0o700, recursive: true });
  chmodSync(backupDirPath(context), 0o700);
  mkdirSync(dir, { mode: 0o700 });
  const backupFile = join(dir, `${peer.name}_psk`);
  atomicWrite(backupFile, `${preSharedKey}\n`, 0o600);
  return dir;
};

export const rotatePreSharedKey = async (
  context: ServerContext,
  peerReference: string,
): Promise<{ backupDir: string; clientPath: string }> => {
  return withFileLock(
    context,
    lockPath(context),
    { busy: 'another wg-psk command is running', waitMs: 1000 },
    async () => {
      const { peer, previousPreSharedKey } = resolvePeerWithPreviousKey(
        context,
        peerReference,
      );
      const paths = {
        client: clientPath(context, peer.name),
        key: keyPath(context, peer.name),
        transfer: transferPath(context, peer.name),
      };
      const keyValue = readKeyFilePreSharedKey(paths.key);
      const clientValue = readClientPreSharedKey(paths.client);
      const transferText = readIfExists(paths.transfer);
      const transferValue =
        transferText === null ? null : readClientPreSharedKey(paths.transfer);
      if (
        keyValue !== peer.preSharedKey ||
        clientValue !== peer.preSharedKey ||
        (transferText !== null && transferValue !== peer.preSharedKey)
      ) {
        throw new NxdError(
          'failed',
          'wireguard peer files do not match the server config',
        );
      }
      const preSharedKey = await generatePreSharedKey(context);
      const backupDir = createPreSharedKeyBackup(
        context,
        peer,
        previousPreSharedKey,
      );
      await applyPreSharedKeyWithRollback(
        context,
        peer,
        preSharedKey,
        previousPreSharedKey,
      );
      return { backupDir, clientPath: paths.transfer };
    },
  );
};

const findLatestPreSharedKeyBackup = (
  context: ServerContext,
  peer: PeerBlock,
): string => {
  const root = backupDirPath(context);
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    throw new NxdError('not-found', 'wireguard rollback copy not found');
  }
  const suffix = `-${peer.ipAddress}`;
  const candidates = names
    .filter((name) => /^\d+-.+$/.test(name) && name.endsWith(suffix))
    .sort((first, second) => {
      const firstTimestamp = Number(first.split('-')[0] ?? 0);
      const secondTimestamp = Number(second.split('-')[0] ?? 0);
      return secondTimestamp - firstTimestamp;
    });
  const latest = candidates.at(0);
  if (latest === undefined) {
    throw new NxdError('not-found', 'wireguard rollback copy not found');
  }
  return join(root, latest);
};

const readRollbackPreSharedKey = (
  context: ServerContext,
  peer: PeerBlock,
): string => {
  const dir = findLatestPreSharedKeyBackup(context, peer);
  const entries = readdirSync(dir);
  const expected = `${peer.name}_psk`;
  if (entries.length !== 1 || entries[0] !== expected) {
    throw new NxdError('failed', 'wireguard rollback copy is not clean');
  }
  const preSharedKey = readKeyFilePreSharedKey(join(dir, expected));
  if (preSharedKey === null || !PRESHARED_KEY_PATTERN.test(preSharedKey)) {
    throw new NxdError('failed', 'wireguard rollback copy has an invalid key');
  }
  return preSharedKey;
};

export const rollbackPreSharedKey = async (
  context: ServerContext,
  peerReference: string,
): Promise<{ clientPath: string }> => {
  return withFileLock(
    context,
    lockPath(context),
    { busy: 'another wg-psk command is running', waitMs: 1000 },
    async () => {
      const { peer, previousPreSharedKey } = resolvePeerWithPreviousKey(
        context,
        peerReference,
      );
      const preSharedKey = readRollbackPreSharedKey(context, peer);
      await applyPreSharedKeyWithRollback(
        context,
        peer,
        preSharedKey,
        previousPreSharedKey,
      );
      return { clientPath: transferPath(context, peer.name) };
    },
  );
};

export const resolvePreSharedKeyPeer = (
  context: ServerContext,
  peerReference: string,
): { ipAddress: string; name: string } => {
  const peer = resolvePeer(readPeerBlocks(context), peerReference);
  return { ipAddress: peer.ipAddress, name: peer.name };
};

export const verifyPreSharedKey = async (
  context: ServerContext,
  peerReference: string,
): Promise<{
  ageSeconds: number;
  handshakeSeconds: number;
  ipAddress: string;
}> => {
  const peer = resolvePeer(readPeerBlocks(context), peerReference);
  if (peer.preSharedKey === null) {
    throw new NxdError(
      'failed',
      `wireguard peer has no PresharedKey: ${peer.name}`,
    );
  }
  const runtime = await readRuntimeKeyStates(context);
  const runtimePreSharedKey =
    runtime.pskByPublicKey.get(peer.publicKey) ?? null;
  if (runtimePreSharedKey !== peer.preSharedKey) {
    throw new NxdError('failed', `verify ${peer.ipAddress}: key mismatch`);
  }
  const completionText = readIfExists(statePath(context, peer.name));
  const completionMilliseconds = Number((completionText ?? '').trim());
  if (
    !Number.isSafeInteger(completionMilliseconds) ||
    completionMilliseconds <= 0
  ) {
    throw new NxdError(
      'failed',
      `verify ${peer.ipAddress}: no rotation time recorded`,
    );
  }
  const handshakeSeconds = runtime.handshakes.get(peer.publicKey) ?? 0;
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  if (
    handshakeSeconds === 0 ||
    nowSeconds - handshakeSeconds >= WIREGUARD_ACTIVE_SECONDS ||
    handshakeSeconds * 1000 <= completionMilliseconds
  ) {
    throw new NxdError(
      'failed',
      `verify ${peer.ipAddress}: no post-change handshake`,
    );
  }
  return {
    ageSeconds: nowSeconds - handshakeSeconds,
    handshakeSeconds,
    ipAddress: peer.ipAddress,
  };
};

export const wireGuardPreSharedKeyUsage =
  'usage: wg-psk inventory | rotate <peer> | verify <peer> | rollback <peer>';
