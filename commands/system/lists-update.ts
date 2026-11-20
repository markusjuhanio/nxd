#!/usr/bin/env node
// lists-update.ts — download every lists row to ctx.listsDir
// (roadmap 2b stage A task A3; also cron 4×/day next to `pihole -g`).
// One line per list — `ok <names> <url>` or `fail <reason> <url>` —
// then `lists: <ok>/<total> ok`. Exit 1 when any list failed; an
// empty table means lists-import apply has not run yet.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { listsUpdate } from '../../core/system/lists-update.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const rows = await listsUpdate(ctx);
  if (rows.length === 0) {
    io.err.write('no lists — run lists-import apply\n');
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
  return ok === rows.length ? 0 : 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
