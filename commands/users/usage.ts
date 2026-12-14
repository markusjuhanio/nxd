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

// row prints one line: count, percent, threats and name, padded to fixed widths
const row = (
  count: number | string,
  name: string,
  percent: string,
  threats: number | string,
): string => {
  return `  ${padLeft(formatThousands(count), 7)} · ${padLeft(percent, 5)} · ${padLeft(formatThousands(threats), 6)} · ${name}\n`;
};

interface SortRow {
  count: number;
  line: string; // the text compared when two rows tie in the sort
  name: string;
  percent: string;
  threats: number;
}

// sort by query count, highest first; equal counts sort by the whole
// line, ascending.
const sortRows = <T extends SortRow>(rows: readonly T[]): T[] => {
  return [...rows].sort(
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

  const accountRows = d.accounts.map((account) => {
    const percent = pct(account.blocked, account.queries);
    return {
      count: account.queries,
      line: `${account.queries}|${account.account}|${percent}`,
      name: account.account,
      percent,
      rows: account.rows,
      threats: account.threats,
    };
  });

  let out = `USAGE · ${wl}\n\nUSERS\n`;
  out += row('queries', 'account / profile', 'block', 'threat');
  for (const account of sortRows(accountRows)) {
    out += row(account.count, account.name, account.percent, account.threats);

    const profileRows: SortRow[] = account.rows.map((profile) => {
      const count = profile.statsOff ? 0 : profile.queries;
      const percent = profile.statsOff
        ? 'off'
        : pct(profile.blocked, profile.queries);
      const threats = profile.statsOff ? 0 : profile.threats;
      return {
        count,
        line: `${count}|${profile.key}|${percent}`,
        name: `  ${profile.key}`,
        percent,
        threats,
      };
    });
    for (const profile of sortRows(profileRows)) {
      // stats-off rows print dashes instead of numbers
      out +=
        profile.percent === 'off'
          ? `  ${padLeft('-', 7)} · ${padLeft('-', 5)} · ${padLeft('-', 6)} · ${profile.name} (stats off)\n`
          : row(profile.count, profile.name, profile.percent, profile.threats);
    }
  }

  // scoped totals exclude stats-off queries, so the "all" label only
  // applies to the unscoped report
  const totalName =
    accountId === undefined
      ? 'all (incl. stats off, deleted)'
      : `total for ${accountId}`;
  out += `\nTOTAL\n${row(d.total.queries, totalName, pct(d.total.blocked, d.total.queries), d.total.threats)}`;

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
