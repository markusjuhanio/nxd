#!/usr/bin/env node
// restore-test.ts — decrypt a local backup copy and check that a
// restore has everything it needs (checks in
// core/system/restore.ts). Mac-side only, no sudo:
//   usage: restore-test.ts [--key <age-identity-file>] <backup-file>
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { isFile } from '../../core/runtime/fsx.ts';
import { testBackupRestore } from '../../core/system/restore.ts';

const USAGE =
  'usage: restore-test.ts [--key <age-identity-file>] <backup-file>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // the arg parse: --key takes a value, a
  // second positional or a missing/non-file backup is a usage error
  let key: string | undefined;
  let backupPath = '';
  let index = 0;
  while (index < args.length) {
    const arg = args[index];
    if (arg === '-h' || arg === '--help') {
      throw new NxdError('usage', USAGE);
    }
    if (arg === '--key' && index + 1 >= args.length) {
      throw new NxdError('usage', USAGE);
    }
    if (arg === '--key') {
      key = args[index + 1];
      index += 2;
      continue;
    }
    if (backupPath !== '') {
      throw new NxdError('usage', USAGE);
    }
    backupPath = arg;
    index += 1;
  }
  if (backupPath === '' || !isFile(backupPath)) {
    throw new NxdError('usage', USAGE);
  }

  const r = await testBackupRestore(ctx, { backup: backupPath, key });
  if (r.kind === 'early') {
    for (const l of r.lines) {
      io.stdout.write(`${l}\n`);
    }
    throw new NxdError('failed', r.lines[0] ?? 'restore failed');
  }
  for (const item of r.items) {
    if (item.kind === 'pass') {
      io.stdout.write(`PASS ${item.label}\n`);
      continue;
    }
    if (item.kind === 'fail') {
      io.stdout.write(`FAIL ${item.label} (needed by ${item.note ?? ''})\n`);
      continue;
    }
    io.stdout.write(`INFO ${item.label}: ${item.note ?? ''}\n`);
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
