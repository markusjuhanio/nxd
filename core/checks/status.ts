// core/checks/status.ts — the /var/lib/admin-audit/*.status readers
// shared by check-all.sh:85-112 and check-details.sh:94-107: [ -r ]
// guard + sed -n 's/^KEY=//p' per key. The age math and LATE flags stay
// in the entries.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

// sed -n 's/^KEY=//p' — every matching line's remainder joined like
// $( ) output; absent key → ''.
const sedValues = (text: string, key: string): string => {
  const re = new RegExp(`^${key}=(.*)$`, 'gm');
  return [...text.matchAll(re)]
    .map((m) => m[1])
    .join('\n')
    .replace(/\n+$/, '');
};

const readStatus = (ctx: ServerContext, name: string): string | null => {
  const path = join(ctx.adminAuditDir, name);
  if (!isReadableFile(path)) {
    return null;
  }
  return readIfExists(path);
};

// check-all.sh:86-87 / check-details.sh:96 — backup.status has TS, COUNT
// and FREE (disk space left, shown by details only).
export const backupStatus = (
  ctx: ServerContext,
): { count: string; free: string; ts: number } | null => {
  const text = readStatus(ctx, 'backup.status');
  if (text === null) {
    return null;
  }
  const ts = sedValues(text, 'TS');
  return {
    count: sedValues(text, 'COUNT'),
    free: sedValues(text, 'FREE'),
    ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0, // ${BKTS:-0} arithmetic → 0
  };
};

export const manualBackupStatus = (
  ctx: ServerContext,
): { ts: number } | null => {
  const text = readStatus(ctx, 'manual-backup.status');
  if (text === null) {
    return null;
  }
  const ts = sedValues(text, 'TS');
  return { ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0 };
};

export const adminLogStatus = (ctx: ServerContext): { ts: number } | null => {
  const text = readStatus(ctx, 'admin-log.status');
  if (text === null) {
    return null;
  }
  const ts = sedValues(text, 'TS');
  return { ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0 };
};
