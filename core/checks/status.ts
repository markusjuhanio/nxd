// core/checks/status.ts — the /var/lib/admin-audit/*.status readers
// shared by check-all.sh:85-112 and check-details.sh:94-107: [ -r ]
// guard + sed -n 's/^KEY=//p' per key. The age math and LATE flags stay
// in the entries.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { sedValues } from '../runtime/config.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

const readStatus = (ctx: ServerContext, name: string): string | null => {
  const path = join(ctx.adminAuditDir, name);
  if (!isReadableFile(path)) {
    return null;
  }
  return readIfExists(path);
};

// check-all.sh:86-87 / check-details.sh:96 — backup.status has TS, COUNT
// and FREE (disk space left, shown by details only); TELEPORTER=missing is
// the degraded-teleporter flag backup-disk appends (decision 2026-11-17
// option b — older files without the line read as false).
export const backupStatus = (
  ctx: ServerContext,
): {
  count: string;
  free: string;
  teleporterMissing: boolean;
  ts: number;
} | null => {
  const text = readStatus(ctx, 'backup.status');
  if (text === null) {
    return null;
  }
  const ts = sedValues(text, 'TS');
  return {
    count: sedValues(text, 'COUNT'),
    free: sedValues(text, 'FREE'),
    teleporterMissing: sedValues(text, 'TELEPORTER') === 'missing',
    ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0, // ${BKTS:-0} arithmetic → 0
  };
};

export const manualBackupStatus = (
  ctx: ServerContext,
): { teleporterMissing: boolean; ts: number } | null => {
  const text = readStatus(ctx, 'manual-backup.status');
  if (text === null) {
    return null;
  }
  const ts = sedValues(text, 'TS');
  return {
    teleporterMissing: sedValues(text, 'TELEPORTER') === 'missing',
    ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0,
  };
};
