// core/checks/since.ts — port of check-since.inc: the start of the
// reporting window is the later of "24 hours ago" and the last reset
// (/etc/check-reset, written by reset-logs).
import type { ServerContext } from '../runtime/context.ts';

import { localYmdHms } from '../pure/format.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface CheckSince {
  sinceDate: string; // '+%Y-%m-%d %H:%M:%S' — the journalctl --since argument
  sinceSec: number;
}

// check-since.inc:2-8. nowSec replaces `date +%s` (callers pass
// Math.floor(nowMs/1000)); the bash NOW env override is not ported — no S2
// caller sets it and sudo env_reset strips it anyway.
export const checkSince = (ctx: ServerContext, nowSec: number): CheckSince => {
  let since = nowSec - 86400;
  if (isReadableFile(ctx.checkReset)) {
    const raw = readIfExists(ctx.checkReset)?.trim();
    // bash: [ "$R" -gt "$SINCE" ] 2>/dev/null — a non-integer R is an
    // arithmetic error, suppressed, leaving SINCE unchanged. Only a plain
    // decimal can win (the file is written by `date +%s`).
    if (raw !== undefined && /^[0-9]+$/.test(raw)) {
      const r = Number(raw);
      if (r > since) {
        since = r;
      }
    }
  }
  return { sinceDate: localYmdHms(since * 1000), sinceSec: since };
};
