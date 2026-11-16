// core/checks/ports.ts — the check-ports.sh:3-7 pipeline lifted out of
// check-ports.ts unchanged so check-all/check-details can reuse it:
// UFW-blocked connections in the reporting window, the journalctl +
// 5-grep pipeline (middle greps may exit 1 on no-match — no pipefail).
// The last grep's exit code travels in `code` like the bash pipeline's
// own status.
import type { ServerContext } from '../runtime/context.ts';

import { bin } from '../runtime/bin.ts';
import { pipe } from '../runtime/exec.ts';
import { checkSince } from './since.ts';

export const droppedPorts = async (
  ctx: ServerContext,
): Promise<{ code: number; stdout: string }> => {
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const since = checkSince(ctx, nowSec);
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
  return { code: res.last.code ?? 1, stdout: res.last.stdout };
};
