// core/checks/status.ts — readers for the /var/lib/admin-audit/*.status
// files: a readable-file guard plus KEY=value extraction.
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { extractValuesForKey } from '../runtime/config.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

const readStatusFileText = (
  context: ServerContext,
  name: string,
): string | null => {
  const path = join(context.adminAuditDir, name);
  if (!isReadableFile(path)) {
    return null;
  }
  return readIfExists(path);
};

// backup.status holds TS, COUNT and FREE (disk space left; only the
// details report shows FREE)
export const readBackupStatus = (
  context: ServerContext,
): {
  count: string;
  free: string;
  timestampSeconds: number;
} | null => {
  const text = readStatusFileText(context, 'backup.status');
  if (text === null) {
    return null;
  }
  const timestampText = extractValuesForKey(text, 'TS');
  return {
    count: extractValuesForKey(text, 'COUNT'),
    free: extractValuesForKey(text, 'FREE'),
    timestampSeconds: /^[0-9]+$/.test(timestampText)
      ? Number(timestampText)
      : 0, // non-decimal or missing → 0
  };
};
