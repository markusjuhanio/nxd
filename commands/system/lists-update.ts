#!/usr/bin/env node
// lists-update.ts — sync the lists table from the source catalog,
// then download every row to ctx.listsDir (roadmap 2b stage A task A3;
// also cron 4×/day). One line per list — `ok <names> <url>` or
// `fail <reason> <url>` — then `lists: <ok>/<total> ok`. Exit 1 when
// any list failed; an empty catalog means nothing is configured. A
// non-empty run ends with the A4 blocklist.cdb rebuild — the
// `blocklist.cdb: … names` and `bundle: v<n>`/`unchanged` lines
// follow the summary.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { listsUpdate } from '../../core/lists/fetch.ts';
import { blocklistSummary } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { runJob } from '../../core/system/jobs.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  return runJob(ctx, 'lists-update', async () => {
    const { bundle, rows } = await listsUpdate(ctx);
    if (rows.length === 0) {
      io.err.write('no lists configured\n');
      return 1;
    }
    let ok = 0;
    for (const r of rows) {
      if (r.error === null) {
        ok++;
        io.out.write(`ok ${r.names} ${r.url}\n`);
      } else {
        io.out.write(`fail ${r.error} ${r.url}\n`);
      }
    }
    io.out.write(`lists: ${ok}/${rows.length} ok\n`);
    if (bundle !== null) {
      io.out.write(`${blocklistSummary(bundle)}\n`);
      io.out.write(
        `bundle: ${bundle.status === 'unchanged' ? 'unchanged' : `v${bundle.version}`}\n`,
      );
    }
    return ok === rows.length ? 0 : 1;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
