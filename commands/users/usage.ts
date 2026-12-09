#!/usr/bin/env node
// usage.ts — prints queries and block percentage per account and profile
// from core/dnsdist/usage.ts getUsage ([days] defaults to 1 = today).
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getUsage } from '../../core/dnsdist/usage.ts';
import {
  compareStrings,
  formatThousands,
  padLeft,
} from '../../core/pure/format.ts';
import { isValidAccountId } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

// pct is the blocked share in percent, or "-" when there are no queries
const pct = (blocked: number, total: number): string => {
  return total > 0 ? `${Math.trunc((blocked * 100) / total)}%` : '-';
};

// row prints one line: count, percent and name, padded to fixed widths
const row = (count: number | string, name: string, percent: string): string => {
  return `  ${padLeft(formatThousands(count), 7)} · ${padLeft(percent, 5)} · ${name}\n`;
};

interface SortRow {
  count: number;
  line: string; // the text compared when two rows tie in the sort
  name: string;
  percent: string;
}

// sort by query count, highest first; equal counts sort by the whole
// line, ascending.
const sortRows = (rows: SortRow[]): SortRow[] => {
  return rows.sort(
    (a, b) => b.count - a.count || compareStrings(a.line, b.line),
  );
};

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  const raw = args[0] || '1'; // unset or empty means 1
  const days = /^[0-9]+$/.test(raw) ? Number(raw) : null;
  const accountId = args[1] || undefined;
  // 3660 is generous; per-profile rows older than 90 days are trimmed,
  // while the service total stays longer
  if (days === null || days < 1 || days > 3660) {
    throw new NxdError('invalid', 'days must be a number, 1-3660');
  }

  if (accountId !== undefined && !isValidAccountId(accountId)) {
    throw new NxdError('invalid', `invalid account ID: ${accountId}`);
  }

  const d = getUsage(ctx, days, accountId);

  // build the window label; the raw arg prints as typed, so '007'
  // prints "last 007 days"
  let wl = days === 1 ? 'today' : `last ${raw} days`;
  if (d.firstDay === null) {
    wl += ' (no data)';
  } else if (d.firstDay !== d.windowStart) {
    wl += ` (data from ${d.firstDay})`;
  }

  const arows: SortRow[] = d.accounts.map((a) => {
    const p = pct(a.blocked, a.queries);
    return {
      count: a.queries,
      line: `${a.queries}|${a.account}|${p}`,
      name: a.account,
      percent: p,
    };
  });

  let out = `USAGE · ${wl}\n\nUSERS\n`;
  out += row('queries', 'account / profile', 'block');
  for (const a of sortRows(arows)) {
    out += row(a.count, a.name, a.percent);
    const acc = d.accounts.find((x) => x.account === a.name);

    const urows: SortRow[] = (acc?.rows ?? []).map((r) => {
      if (r.statsOff) {
        return {
          count: 0,
          line: `0|${r.key}|off`,
          name: `  ${r.key}`,
          percent: 'off',
        };
      }
      const p = pct(r.blocked, r.queries);
      return {
        count: r.queries,
        line: `${r.queries}|${r.key}|${p}`,
        name: `  ${r.key}`,
        percent: p,
      };
    });
    for (const u of sortRows(urows)) {
      // stats-off rows print dashes instead of numbers
      out +=
        u.percent === 'off'
          ? `  ${padLeft('-', 7)} · ${padLeft('-', 5)} · ${u.name} (stats off)\n`
          : row(u.count, u.name, u.percent);
    }
  }

  // scoped totals exclude stats-off queries, so the "all" label only
  // applies to the unscoped report
  const totalName =
    accountId === undefined
      ? 'all (incl. stats off, deleted)'
      : `total for ${accountId}`;
  out += `\nTOTAL\n${row(d.total.queries, totalName, pct(d.total.blocked, d.total.queries))}`;

  // the limits section: "LIMITS · none", or the refused count plus one
  // row per entry
  out += '\n';
  if (d.limits.ip + d.limits.user === 0) {
    out += 'LIMITS · none\n';
  } else {
    out += `LIMITS · ${d.limits.ip + d.limits.user} refused\n`;
    for (const e of d.limits.entries) {
      out += `  ${padLeft(e.value, 6)} · ${e.key === 'ip' ? 'per-IP limit' : e.key}\n`;
    }
  }
  io.stdout.write(out);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
