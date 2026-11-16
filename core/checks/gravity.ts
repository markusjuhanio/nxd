// core/checks/gravity.ts — port of gravity.inc: last blocklist update
// (gravity) from gravity.db → "Nh ago · X.XM domains" + the LATE flag.
// The bash invocation has no -noheader/-cmd flags (gravity.inc:3), so the
// fixed-flag piholeQuery does not fit — a direct run instead.
import type { ServerContext } from '../runtime/context.ts';

import { fmtF } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// awk numeric coercion: leading numeric prefix, else 0 (awk -v n).
const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};

export interface GravityStatus {
  late: boolean; // GRVLATE — older than 12 h or unknown
  text: string; // LISTS
}

// gravity.inc:3-11 — GRVT before the first |, GRVN after the last;
// non-numeric GRVT → "unknown" + late; >12 h → " · LATE" + late.
export const gravityStatus = async (
  ctx: ServerContext,
  nowSec: number,
): Promise<GravityStatus> => {
  let grv: string;
  try {
    grv = (
      await run(
        [
          bin.piholeFtl,
          'sqlite3',
          '-list',
          ctx.gravityDb,
          "select (select value from info where property='updated'), " +
            "(select value from info where property='gravity_count');",
        ],
        { allowFail: true, runner: ctx.runner, stderr: 'ignore' }, // 2>/dev/null
      )
    ).stdout.replace(/\n+$/, '');
  } catch {
    grv = '';
  }
  const ts = grv.split('|', 1)[0];
  const n = grv.slice(grv.lastIndexOf('|') + 1);
  if (!/^[0-9]+$/.test(ts)) {
    return { late: true, text: 'unknown' };
  }
  const hours = Math.trunc((nowSec - Number(ts)) / 3600);
  // awk -v n + printf %.1fM
  const m = fmtF(awkNum(n) / 1000000, 1);
  const late = hours > 12;
  return {
    late,
    text: `${hours}h ago · ${m}M domains${late ? ' · LATE' : ''}`,
  };
};
