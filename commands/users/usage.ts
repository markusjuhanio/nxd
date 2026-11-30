#!/usr/bin/env node
// usage.ts — prints queries and block percentage per account and profile
// from core/dnsdist/usage.ts getUsage ([days] defaults to 1 = today).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getUsage } from '../../core/dnsdist/usage.ts';
import { cmpStr, fmt, padLeft } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

// pct(): blocked*100/total % when total > 0, else "-"
const pct = (blocked: number, total: number): string => {
  return total > 0 ? `${Math.trunc((blocked * 100) / total)}%` : '-';
};

// row(): "  %7s · %5s · %s" of fmt(n), pct, name
const row = (n: number | string, name: string, p: string): string => {
  return `  ${padLeft(fmt(n), 7)} · ${padLeft(p, 5)} · ${name}\n`;
};

interface SortRow {
  line: string; // the exact "n|name|pct" text sort's last resort compares
  n: number;
  name: string;
  p: string;
}

// sort numeric descending on the query count; ties fall to the
// whole-line compare, ascending.
const sortRows = (rows: SortRow[]): SortRow[] => {
  return rows.sort((a, b) => b.n - a.n || cmpStr(a.line, b.line));
};

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const raw = args[0] || '1'; // unset or empty → 1
  const days = /^[0-9]+$/.test(raw) ? Number(raw) : null;
  // 3660 is generous — _all rows outlive the 90-day row trim
  if (days === null || days < 1 || days > 3660) {
    throw new NxdError('invalid', 'days must be a number, 1-3660');
  }
  const d = getUsage(ctx, days);
  // window label + "(no data)" / "(data from …)"
  // windowStart comes from the same clock read as the stats window
  // the days label echoes the raw arg — '007' prints "last 007 days"
  let wl = days === 1 ? 'today' : `last ${raw} days`;
  if (d.firstDay === null) {
    wl += ' (no data)';
  } else if (d.firstDay !== d.windowStart) {
    wl += ` (data from ${d.firstDay})`;
  }
  const arows: SortRow[] = d.accounts.map((a) => {
    const p = pct(a.blocked, a.queries);
    return {
      line: `${a.queries}|${a.account}|${p}`,
      n: a.queries,
      name: a.account,
      p,
    };
  });
  let out = `USAGE · ${wl}\n\nUSERS\n`;
  out += row('queries', 'account / profile', 'block');
  for (const a of sortRows(arows)) {
    out += row(a.n, a.name, a.p);
    const acc = d.accounts.find((x) => x.account === a.name);
    const urows: SortRow[] = (acc?.rows ?? []).map((r) => {
      if (r.statsOff) {
        return { line: `0|${r.key}|off`, n: 0, name: `  ${r.key}`, p: 'off' };
      }
      const p = pct(r.blocked, r.queries);
      return {
        line: `${r.queries}|${r.key}|${p}`,
        n: r.queries,
        name: `  ${r.key}`,
        p,
      };
    });
    for (const u of sortRows(urows)) {
      // stats-off rows print dashes, not numbers; the name already
      // carries the two-space indent and the '(stats off)' suffix is
      // appended here
      out +=
        u.p === 'off'
          ? `  ${padLeft('-', 7)} · ${padLeft('-', 5)} · ${u.name} (stats off)\n`
          : row(u.n, u.name, u.p);
    }
  }
  out += `\nTOTAL\n${row(d.total.queries, 'all (incl. stats off, deleted)', pct(d.total.blocked, d.total.queries))}`;
  // ratelimit: "LIMITS · none" or "N refused" + rows
  out += '\n';
  if (d.limits.ip + d.limits.user === 0) {
    out += 'LIMITS · none\n';
  } else {
    out += `LIMITS · ${d.limits.ip + d.limits.user} refused\n`;
    for (const e of d.limits.entries) {
      out += `  ${padLeft(e.value, 6)} · ${e.key === 'ip' ? 'per-IP limit' : e.key}\n`;
    }
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
