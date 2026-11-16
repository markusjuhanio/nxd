#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { checkSince } from '../../../core/checks/since.ts';
import { bin } from '../../../core/runtime/bin.ts';
// check-ports.ts — UFW-blocked connections in the reporting window
// (ports check-ports.sh; exit code is the last grep's, like the pipeline).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { pipe } from '../../../core/runtime/exec.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const since = checkSince(ctx, nowSec);
  // check-ports.sh:4-7 — journalctl | 4× grep -v | grep; middle greps may
  // exit 1 on no-match without failing the pipeline (no pipefail in bash)
  const res = await pipe(
    [
      [bin.journalctl, '_TRANSPORT=kernel', '--since', since.sinceDate],
      [bin.grep, 'UFW BLOCK'],
      [
        bin.grep,
        '-vE',
        'SRC=(127\\.|192\\.168\\.|10\\.|fe80:|0000:0000:0000:0000:0000:0000:0000:0000)',
      ],
      [bin.grep, '-vE', 'SPT=(80|443|853) '],
      [bin.grep, '-vE', 'DPT=(80|443|853|51820) '],
      [bin.grep, '-v', 'PROTO=ICMP'],
    ],
    { allowFail: true, runner: ctx.runner },
  );
  io.out.write(res.last.stdout);
  return res.last.code ?? 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
