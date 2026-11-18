#!/usr/bin/env node
// usage.ts — prints queries and block percentage per account and profile
// from core/dnsdist/usage.ts getUsage ([days] defaults to 1 = today).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getUsage } from '../../core/dnsdist/usage.ts';
import { cmpStr, fmt, padLeft } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

// usage.sh:26 — pct(): blocked*100/total % when total > 0, else "-"
const pct = (blocked: number, total: number): string => {
  return total > 0 ? `${Math.trunc((blocked * 100) / total)}%` : '-';
};

// usage.sh:28 — row(): "  %7s · %5s · %s" of fmt(n), pct, name
const row = (n: number | string, name: string, p: string): string => {
  return `  ${padLeft(fmt(n), 7)} · ${padLeft(p, 5)} · ${name}\n`;
};

interface SortRow {
  line: string; // the exact "n|name|pct" text sort's last resort compares
  n: number;
  name: string;
  p: string;
}

// sort -t'|' -k1,1nr (usage.sh:40,45): numeric desc on field 1; ties fall to
// the last-resort whole-line compare, which honors no global -r → ascending.
const sortRows = (rows: SortRow[]): SortRow[] => {
  return rows.sort((a, b) => b.n - a.n || cmpStr(a.line, b.line));
};

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  const raw = args[0] || '1'; // ${1:-1}: unset or empty → 1
  const days = /^[0-9]+$/.test(raw) ? Number(raw) : null;
  if (days === null || days < 1) {
    throw new NxdError('invalid', 'days must be a number, at least 1');
  }
  const d = getUsage(ctx, days);
  // usage.sh:9-16 — window label + "(no data)" / "(data from …)";
  // windowStart comes from the same clock read as the stats window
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
      // usage.sh:46 — stats-off rows print dashes, not numbers; the name
      // already carries the two-space indent ("  $l (stats off)")
      out +=
        u.p === 'off'
          ? `  ${padLeft('-', 7)} · ${padLeft('-', 5)} · ${u.name} (stats off)\n`
          : row(u.n, u.name, u.p);
    }
  }
  out += `\nTOTAL\n${row(d.total.queries, 'all (incl. stats off, deleted)', pct(d.total.blocked, d.total.queries))}`;
  // usage.sh:53-55 — ratelimit.inc: "LIMITS · none" or "N refused" + rows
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
