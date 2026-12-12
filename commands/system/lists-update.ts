#!/usr/bin/env node
// lists-update.ts — sync the lists table from the source catalog,
// then download every row to ctx.listsDir; also cron 4×/day.
// One line per list — `ok <names> <url>` or
// `fail <reason> <url>` — then `lists: <ok>/<total> ok`. Throws when
// any list failed or the catalog is empty (exit 1 via runMain). A
// non-empty run ends with the blocklist.cdb rebuild — the
// `blocklist.cdb: … names` and `bundle: v<n>`/`unchanged` lines
// follow the summary.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { updateLists } from '../../core/lists/fetch.ts';
import {
  blocklistSummary,
  formatBundleStatus,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { runJob } from '../../core/system/jobs.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  return runJob(ctx, 'lists-update', async () => {
    const { bundle, rows } = await updateLists(ctx);
    if (rows.length === 0) {
      throw new NxdError('failed', 'no lists configured');
    }
    const okCount = rows.filter((row) => row.error === null).length;
    for (const row of rows) {
      const line =
        row.error === null
          ? `ok ${row.names} ${row.url}`
          : `fail ${row.error} ${row.url}`;
      io.stdout.write(`${line}\n`);
    }

    io.stdout.write(`lists: ${okCount}/${rows.length} ok\n`);
    if (bundle !== null) {
      io.stdout.write(`${blocklistSummary(bundle)}\n`);
      io.stdout.write(
        `bundle: ${formatBundleStatus(bundle.status, bundle.version)}\n`,
      );
    }

    if (okCount !== rows.length) {
      throw new NxdError(
        'failed',
        `${rows.length - okCount} of ${rows.length} lists failed`,
      );
    }
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
