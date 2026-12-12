#!/usr/bin/env node
// cdb-fixture.ts — write the blocklist.cdb variants + VERSION marker that
// server/dnsdist/test-cdb.conf's maintenance() reloads.
// Run on mini: node /opt/nxd/commands/system/cdb-fixture.ts <dir> <variant>
//   v1      example.com→192.0.2.10, ads.example.com→192.0.2.20
//   v2      same keys, values .11/.21
//   v1old   v1 bytes with mtime forced to 2020-01-01 (reload-of-older proof)
//   garbage 100 zero bytes (unreadable cdb)
//   missing deletes blocklist.cdb (open failure at reload)
//   empty   2048 zero bytes (readable header, zero-length tables)
import {
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { CdbEntry } from '../../core/cdb/write.ts';
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { encodeDnsWireName } from '../../core/cdb/names.ts';
import { writeCdbImage } from '../../core/cdb/write.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE =
  'usage: cdb-fixture <dir-under-/tmp> <v1|v2|v1old|garbage|missing|empty>';
const DIR_RE = /^\/tmp\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const VARIANTS = new Set(['v1', 'v2', 'v1old', 'garbage', 'missing', 'empty']);

// realpath the deepest existing ancestor of dir and re-join the
// missing tail: a symlinked component (or the dir itself, e.g.
// /tmp/x -> /etc) resolves outside the real /tmp and is refused
const resolveTmpDir = (dir: string): string => {
  const tail: string[] = [];
  let cur = dir;
  while (!existsSync(cur)) {
    tail.unshift(basename(cur));
    cur = dirname(cur);
  }
  // the real /tmp — /private/tmp on the Mac test host
  const tmpRoot = realpathSync('/tmp');
  const resolved = join(realpathSync(cur), ...tail);
  if (resolved !== tmpRoot && !resolved.startsWith(`${tmpRoot}/`)) {
    throw new NxdError('usage', USAGE);
  }
  return resolved;
};

const V1: CdbEntry[] = [
  { key: encodeDnsWireName('example.com'), value: Buffer.from('192.0.2.10') },
  {
    key: encodeDnsWireName('ads.example.com'),
    value: Buffer.from('192.0.2.20'),
  },
];
const V2: CdbEntry[] = [
  { key: encodeDnsWireName('example.com'), value: Buffer.from('192.0.2.11') },
  {
    key: encodeDnsWireName('ads.example.com'),
    value: Buffer.from('192.0.2.21'),
  },
];

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  if (args.length !== 2) {
    throw new NxdError('usage', USAGE);
  }
  const variant = args[1];
  if (
    !DIR_RE.test(args[0]) ||
    args[0].includes('..') ||
    !VARIANTS.has(variant)
  ) {
    throw new NxdError('usage', USAGE);
  }
  const dir = resolveTmpDir(args[0]);
  mkdirSync(dir, { recursive: true });
  const cdb = join(dir, 'blocklist.cdb');
  switch (variant) {
    case 'v1':
      writeCdbImage(cdb, V1);
      break;
    case 'v2':
      writeCdbImage(cdb, V2);
      break;
    case 'v1old': {
      writeCdbImage(cdb, V1);
      const old = new Date('2020-01-01T00:00:00Z');
      utimesSync(cdb, old, old);
      break;
    }
    case 'garbage':
      writeFileSync(cdb, Buffer.alloc(100));
      break;
    case 'missing':
      rmSync(cdb, { force: true });
      break;
    case 'empty':
      writeFileSync(cdb, Buffer.alloc(2048));
      break;
    default:
      throw new NxdError('invalid', `unknown variant: ${variant}`);
  }
  writeFileSync(join(dir, 'VERSION'), `${variant}\n`);
  io.stdout.write(
    `blocklist.cdb: ${variant === 'missing' ? 'removed' : variant}\nVERSION: ${variant}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
