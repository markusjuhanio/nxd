#!/usr/bin/env node
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { readRatelimit } from '../../../core/dnsdist/ratelimit.ts';
import { statsDayFiles, statsSum } from '../../../core/dnsdist/stats.ts';
import { cmpStr, daysAgoYmd, fmt, padLeft } from '../../../core/pure/format.ts';
// usage.ts — queries and block percentage per account and profile
// (ports usage.sh; [days] defaults to 1 = today).
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua } from '../../../core/users/users.ts';

// usage.sh:8 — [[ "$DAYS" =~ ^[0-9]+$ ]] && [ "$DAYS" -ge 1 ]: digits only,
// then bash arithmetic — a leading zero makes it octal ('010' = 8 days,
// '08'/'09' are invalid octal and take the error branch).
const bashDays = (s: string): number | null => {
  if (!/^[0-9]+$/.test(s)) {
    return null;
  }
  if (s.length > 1 && s.startsWith('0')) {
    if (/[89]/.test(s)) {
      return null;
    }
    return parseInt(s, 8);
  }
  return Number(s);
};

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
  const days = bashDays(raw);
  if (days === null || days < 1) {
    io.err.write('days must be a number, at least 1\n');
    return 1;
  }
  const nowMs = ctx.nowMs ?? Date.now();
  // usage.sh:9-16 — window label + "(no data)" / "(data from …)"
  let wl = days === 1 ? 'today' : `last ${raw} days`;
  const files = statsDayFiles(ctx, days, nowMs);
  if (files.length === 0) {
    wl += ' (no data)';
  } else {
    const first = files[files.length - 1].ymd; // oldest existing file
    if (first !== daysAgoYmd(days - 1, nowMs)) {
      wl += ` (data from ${first})`;
    }
  }
  // usage.sh:17-22 — ACC (user/profile → acct) and OFF (stats=false) maps
  const acc = new Map<string, string>();
  const off = new Set<string>();
  for (const r of parseUsersLua(readIfExists(ctx.usersLua) ?? '')) {
    const k = `${r.user}/${r.profile}`;
    acc.set(k, r.acct);
    if (r.statsOff) {
      off.add(k);
    }
  }
  const sums = statsSum(ctx, days, nowMs);
  const acctOf = (k: string): string => {
    const a = acc.get(k);
    return a === undefined || a === '' ? 'unknown' : a;
  };
  const sumOf = (k: string): { blocked: number; queries: number } =>
    sums.get(k) ?? { blocked: 0, queries: 0 };
  // usage.sh:33-37 — per-account query/block totals
  const aq = new Map<string, number>();
  const ab = new Map<string, number>();
  for (const k of acc.keys()) {
    const a = acctOf(k);
    const s = sumOf(k);
    aq.set(a, (aq.get(a) ?? 0) + s.queries);
    ab.set(a, (ab.get(a) ?? 0) + s.blocked);
  }
  const arows: SortRow[] = [...aq.keys()].map((a) => {
    const n = aq.get(a) ?? 0;
    const p = pct(ab.get(a) ?? 0, n);
    return { line: `${n}|${a}|${p}`, n, name: a, p };
  });
  let out = `USAGE · ${wl}\n\nUSERS\n`;
  out += row('queries', 'account / profile', 'block');
  for (const a of sortRows(arows)) {
    out += row(a.n, a.name, a.p);
    const urows: SortRow[] = [];
    for (const k of acc.keys()) {
      if (acctOf(k) !== a.name) {
        continue;
      }
      const s = sumOf(k);
      if (off.has(k)) {
        urows.push({ line: `0|${k}|off`, n: 0, name: `  ${k}`, p: 'off' });
      } else {
        const p = pct(s.blocked, s.queries);
        urows.push({
          line: `${s.queries}|${k}|${p}`,
          n: s.queries,
          name: `  ${k}`,
          p,
        });
      }
    }
    for (const u of sortRows(urows)) {
      // usage.sh:46 — stats-off rows print dashes, not numbers; the name
      // already carries the two-space indent ("  $l (stats off)")
      out +=
        u.p === 'off'
          ? `  ${padLeft('-', 7)} · ${padLeft('-', 5)} · ${u.name} (stats off)\n`
          : row(u.n, u.name, u.p);
    }
  }
  const all = sumOf('_all');
  out += `\nTOTAL\n${row(all.queries, 'all (incl. stats off, deleted)', pct(all.blocked, all.queries))}`;
  // usage.sh:53-55 — ratelimit.inc: "LIMITS · none" or "N refused" + rows
  const rl = readRatelimit(ctx);
  out += '\n';
  if (rl.ip + rl.user === 0) {
    out += 'LIMITS · none\n';
  } else {
    out += `LIMITS · ${rl.ip + rl.user} refused\n`;
    for (const e of rl.entries) {
      out += `  ${padLeft(e.value, 6)} · ${e.key === 'ip' ? 'per-IP limit' : e.key}\n`;
    }
  }
  io.out.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
