#!/usr/bin/env node
// restore-test.ts — decrypt a local backup copy and check that a
// restore has everything it needs (checks in
// core/system/restore-test.ts). Mac-side only, no sudo:
//   usage: restore-test.ts [--key <age-identity-file>] <backup-file>
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { RestoreItem } from '../../core/system/restore-test.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { isFile } from '../../core/runtime/fsx.ts';
import { testRestore } from '../../core/system/restore-test.ts';

const usage = (io: Io): number => {
  io.err.write(
    'usage: restore-test.ts [--key <age-identity-file>] <backup-file>\n',
  );
  return 2;
};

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
  io: Io,
): Promise<number> => {
  // restore-test.sh:10-18 — the arg parse: --key takes a value, a
  // second positional or a missing/non-file backup is a usage error
  let key: string | undefined;
  let bak = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--key') {
      if (i + 1 >= args.length) {
        return usage(io);
      }
      key = args[++i];
    } else if (a === '-h' || a === '--help') {
      return usage(io);
    } else {
      if (bak !== '') {
        return usage(io);
      }
      bak = a;
    }
  }
  if (bak === '' || !isFile(bak)) {
    return usage(io);
  }

  const r = await testRestore(ctx, { backup: bak, key });
  if (r.kind === 'early') {
    for (const l of r.lines) {
      io.out.write(`${l}\n`);
    }
    return 1;
  }
  for (const item of r.items) {
    io.out.write(`${itemLine(item)}\n`);
  }
  io.out.write('---\n');
  io.out.write(`result: ${r.pass} passed, ${r.fail} failed\n`);
  return r.fail === 0 ? 0 : 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: false });
}
