#!/usr/bin/env node
// restore-test.ts — decrypt a local backup copy and check that a
// restore has everything it needs (checks in
// core/system/restore.ts). Mac-side only, no sudo:
//   usage: restore-test.ts [--key <age-identity-file>] <backup-file>
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { RestoreItem } from '../../core/system/restore.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { isFile } from '../../core/runtime/fsx.ts';
import { testBackupRestore } from '../../core/system/restore.ts';

const USAGE =
  'usage: restore-test.ts [--key <age-identity-file>] <backup-file>';

const itemLine = (item: RestoreItem): string => {
  if (item.kind === 'pass') {
    return `PASS ${item.label}`;
  }
  if (item.kind === 'fail') {
    return `FAIL ${item.label} (needed by ${item.note ?? ''})`;
  }
  return `INFO ${item.label}: ${item.note ?? ''}`;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // the arg parse: --key takes a value, a
  // second positional or a missing/non-file backup is a usage error
  let key: string | undefined;
  let bak = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--key') {
      if (i + 1 >= args.length) {
        throw new NxdError('usage', USAGE);
      }
      key = args[++i];
    } else if (a === '-h' || a === '--help') {
      throw new NxdError('usage', USAGE);
    } else {
      if (bak !== '') {
        throw new NxdError('usage', USAGE);
      }
      bak = a;
    }
  }
  if (bak === '' || !isFile(bak)) {
    throw new NxdError('usage', USAGE);
  }

  const r = await testBackupRestore(ctx, { backup: bak, key });
  if (r.kind === 'early') {
    for (const l of r.lines) {
      io.stdout.write(`${l}\n`);
    }
    throw new NxdError('failed', r.lines[0] ?? 'restore failed');
  }
  for (const item of r.items) {
    io.stdout.write(`${itemLine(item)}\n`);
  }
  io.stdout.write('---\n');
  io.stdout.write(`result: ${r.pass} passed, ${r.fail} failed\n`);
  if (r.fail > 0) {
    throw new NxdError(
      'failed',
      `${r.fail} of ${r.pass + r.fail} checks failed`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
