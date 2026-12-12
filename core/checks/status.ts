import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { extractValuesForKey } from '../runtime/config.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

// backup.status holds TS, COUNT and FREE (disk space left; only the
// details report shows FREE)
export const readBackupStatus = (
  context: ServerContext,
): {
  count: string;
  free: string;
  timestampSeconds: number;
} | null => {
  const path = join(context.adminAuditDir, 'backup.status');
  if (!isReadableFile(path)) {
    return null;
  }
  const text = readIfExists(path);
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
