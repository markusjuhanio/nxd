// core/checks/status.ts — the /var/lib/admin-audit/*.status readers
// shared by check-all and check-details: a readable-file guard plus
// KEY=value extraction per key. The age math and LATE flags stay in
// the entries.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { extractValuesForKey } from '../runtime/config.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

const readStatus = (ctx: ServerContext, name: string): string | null => {
  const path = join(ctx.adminAuditDir, name);
  if (!isReadableFile(path)) {
    return null;
  }
  return readIfExists(path);
};

// backup.status has TS, COUNT and FREE (disk space left, shown by
// details only)
export const backupStatus = (
  ctx: ServerContext,
): {
  count: string;
  free: string;
  ts: number;
} | null => {
  const text = readStatus(ctx, 'backup.status');
  if (text === null) {
    return null;
  }
  const ts = extractValuesForKey(text, 'TS');
  return {
    count: extractValuesForKey(text, 'COUNT'),
    free: extractValuesForKey(text, 'FREE'),
    ts: /^[0-9]+$/.test(ts) ? Number(ts) : 0, // non-decimal or missing → 0
  };
};
