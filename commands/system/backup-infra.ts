#!/usr/bin/env node
// backup-infra.ts — collect system state and encrypt it into a backup
// archive (logic in core/system/backup-infra.ts). `backup-infra auto`
// is spawned by backup-disk (age → the USB disk); a bare run is the
// manual gpg backup.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { backupInfra } from '../../core/system/backup-infra.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const mode = args[0] === 'auto' ? 'auto' : 'manual';
  const out = await backupInfra(ctx, mode);
  io.out.write(`backup: ${out}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
