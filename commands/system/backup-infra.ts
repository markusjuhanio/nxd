#!/usr/bin/env node
// backup-infra.ts — collect system state and encrypt it into a backup
// archive (logic in core/system/backup-infra.ts). `backup-infra auto`
// is spawned by backup-disk (age → the USB disk); a bare run is the
// manual gpg backup. A failed teleporter export warns on stderr, and
// in auto mode the `teleporter: missing` marker line on stdout tells
// backup-disk the run was degraded (decision 2026-11-17 option b).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import {
  backupInfra,
  TELEPORTER_MISSING,
} from '../../core/system/backup-infra.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const mode = args[0] === 'auto' ? 'auto' : 'manual';
  // the stderr warning goes through the hook so it lands at collectState
  // time like backup-infra.sh:20 — a thrown mount/encrypt failure later
  // still printed it
  const r = await backupInfra(ctx, mode, {
    onTeleporterMissing: () => {
      io.err.write('teleporter failed: export it from the web UI\n');
    },
  });
  io.out.write(`backup: ${r.out}\n`);
  if (mode === 'auto' && r.teleporterMissing) {
    io.out.write(`${TELEPORTER_MISSING}\n`);
  }
  return r.teleporterMissing ? 1 : 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
