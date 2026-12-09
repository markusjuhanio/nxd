#!/usr/bin/env node
// backup.ts — the whole USB age backup in one run (logic in
// core/system/backups.ts): prints `backup: <path>` and the df line,
// warns on stderr when the data.sqlite snapshot failed, the
// empty-dir diagnostic on stderr; exit 0 ok / 1 empty. A bare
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
  // a failed snapshot still ships an archive, but it holds no
  // data.sqlite — the run stays 'ok' yet the owner must see it
  if (r.snapshotState === 'failed') {
    io.stderr.write(
      'warning: data.sqlite snapshot failed — this backup has no data recovery path\n',
    );
  }
  if (r.errorLine !== null) {
    throw new NxdError('failed', r.errorLine);
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
