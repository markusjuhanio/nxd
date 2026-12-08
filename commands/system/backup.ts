#!/usr/bin/env node
// backup.ts — the whole USB age backup in one run (logic in
// core/system/backups.ts): prints `backup: <path>` and the df line,
// the empty-dir diagnostic on stderr; exit 0 ok / 1 empty. A bare
// `sudo backup` is also the on-demand run — no args.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { runBackup } from '../../core/system/backups.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  const r = await runBackup(ctx);
  io.stdout.write(`backup: ${r.outputPath}\n`);
  io.stdout.write(`${r.diskFreeLine}\n`);
  if (r.errorLine !== null) {
    throw new NxdError('failed', r.errorLine);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
