#!/usr/bin/env node
// backup-disk.ts — nightly USB backup (logic in
// core/system/backup-disk.ts): forwards the backup-infra child's
// stdout, the df line and the empty-glob diagnostic, then maps the
// result kind to the bash exit status (0 / 2 / the child's own code).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { execCode } from '../../core/runtime/exec.ts';
import { backupDisk } from '../../core/system/backup-disk.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const r = await backupDisk(ctx);
  io.out.write(r.childOutput);
  if (r.dfLine !== null) {
    io.out.write(`${r.dfLine}\n`);
  }
  if (r.errLine !== null) {
    io.err.write(`${r.errLine}\n`);
  }
  if (r.kind === 'ok') {
    return 0;
  }
  if (r.kind === 'empty') {
    return 2;
  }
  return execCode(r.child);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
