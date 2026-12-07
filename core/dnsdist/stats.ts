// core/dnsdist/stats.ts — the daily query counts dnsdist writes
// to /var/lib/nxd-stats/YYYY-MM-DD.stats (lines "<user>/<profile> <q> <b>",
// plus "_all"): the readers, the file-name matchers, the all-time
// _all sum, the row drops and the 90-day trim.
import { readdirSync, unlinkSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import {
  compareStrings,
  formatDateDaysAgo,
  formatLocalDate,
  legacyUserKey,
  parseLeadingNumber,
  userKey,
} from '../pure/format.ts';
import { atomicWrite, isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface StatDayFile {
  day: number; // days before today (0 = today)
  path: string;
  ymd: string;
}

// the per-day file list for today and the days before, in ascending
// age order (today first).
export const statsDayFiles = (
  ctx: ServerContext,
  days: number,
  nowMs: number,
): StatDayFile[] => {
  const out: StatDayFile[] = [];
  for (let i = 0; i < days; i++) {
    const ymd = formatDateDaysAgo(i, nowMs);
    const path = `${ctx.statsDir}/${ymd}.stats`;
    if (isReadableFile(path)) {
      out.push({ day: i, path, ymd });
    }
  }
  return out;
};

// today's dnsdist totals: today's stats file's `_all` row, fields 2/3
// numerically coerced (missing file or row → 0/0).
export const todayTotals = (ctx: ServerContext, nowMs: number): StatTotals => {
  const todayFiles = statsDayFiles(ctx, 1, nowMs);
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];

  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');

  const statF = allLine?.trim().split(/\s+/) ?? [];
  return {
    blocked: parseLeadingNumber(statF[2] ?? ''),
    queries: parseLeadingNumber(statF[1] ?? ''),
  };
};

// per-key query/blocked sums over the day files' 3-field rows:
// fields split on whitespace runs, and each count is read from the
// leading number in its field.
export const statsSum = (
  ctx: ServerContext,
  days: number,
  nowMs: number,
): Map<string, { blocked: number; queries: number }> => {
  const sums = new Map<string, { blocked: number; queries: number }>();
  for (const { path } of statsDayFiles(ctx, days, nowMs)) {
    const text = readIfExists(path);
    if (text === null) {
      continue;
    }

    for (const line of text.split('\n')) {
      const f = line.split(/\s+/).filter((s) => s !== '');
      if (f.length !== 3) {
        continue;
      }

      const cur = sums.get(f[0]) ?? { blocked: 0, queries: 0 };
      cur.queries += parseLeadingNumber(f[1]);
      cur.blocked += parseLeadingNumber(f[2]);
      sums.set(f[0], cur);
    }
  }
  return sums;
};

// strict YYYY-MM-DD.stats digit shape; the listing is name-only, so
// directories count too.
export const isStatsDayName = (name: string): boolean => {
  return /^\d{4}-\d{2}-\d{2}\.stats$/.test(name);
};

// the looser day-file match: exactly 16 chars, '-' at index 4 and 7,
// '.stats' tail; the other positions accept any character.
export const isStatsGlobName = (name: string): boolean => {
  return (
    name.length === 16 &&
    name[4] === '-' &&
    name[7] === '-' &&
    name.endsWith('.stats')
  );
};

export interface StatTotals {
  blocked: number;
  queries: number;
}

// the all-time _all sums. Differences from statsSum: no 3-field check
// (any line whose first field is _all counts fields 2/3), all matched
// files concatenated as ONE stream (a missing trailing newline merges
// the last record of one file with the first of the next), files in
// sorted order.
export const statsAllTime = (ctx: ServerContext): StatTotals => {
  const out: StatTotals = { blocked: 0, queries: 0 };
  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return out; // missing dir → zeros
  }

  let text = '';
  for (const name of names.filter(isStatsGlobName).sort(compareStrings)) {
    text += readIfExists(`${ctx.statsDir}/${name}`) ?? '';
  }

  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  for (const line of lines) {
    const f = line.split(/\s+/).filter((s) => s !== '');
    if (f[0] === '_all') {
      out.queries += parseLeadingNumber(f[1] ?? '');
      out.blocked += parseLeadingNumber(f[2] ?? '');
    }
  }
  return out;
};

// daily retention: per-profile rows are kept 90 days; the service
// total (_all) is kept longer — one anonymous line per day.
export const trimStats = (ctx: ServerContext, nowMs: number): void => {
  const keepRows = formatDateDaysAgo(90, nowMs);

  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return; // unreadable dir → nothing to trim
  }

  for (const name of names.filter(isStatsGlobName).sort(compareStrings)) {
    if (compareStrings(name.slice(0, 10), keepRows) >= 0) {
      continue;
    }

    const path = `${ctx.statsDir}/${name}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // unreadable entry → skipped
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }

    // a file whose rows are all "_all" is already fully trimmed
    if (!lines.some((l) => !l.startsWith('_all '))) {
      continue;
    }

    const kept = lines.filter((l) => l.startsWith('_all '));
    // kept lines each with a newline; an empty result leaves an empty
    // file. Atomic: a crash mid-write never leaves a truncated day file.
    atomicWrite(path, kept.length === 0 ? '' : `${kept.join('\n')}\n`, 0o644);
  }

  // /var/lib/nxd-threats/<date>.log: the queried names expire with the
  // same 90-day window — whole files, nothing kept inside them
  let threats: string[];
  try {
    threats = readdirSync(ctx.threatsDir);
  } catch {
    return;
  }

  for (const name of threats) {
    if (
      /^\d{4}-\d{2}-\d{2}\.log$/.test(name) &&
      compareStrings(name.slice(0, 10), keepRows) < 0
    ) {
      try {
        unlinkSync(`${ctx.threatsDir}/${name}`);
      } catch {
        // unreadable entry → leave it; the file is data, not a crash cause
      }
    }
  }
};

// the user-key alternation the drop matchers need: the current
// 'acct/user' slash form plus the legacy 'acct_user' underscore form
// the 90-day retention window can still hold. acct and user are
// [a-z0-9] by validation, so neither needs regex escaping.
const userKeyAlt = (acct: string, user: string): string => {
  return `(?:${userKey(acct, user)}|${legacyUserKey(acct, user)})`;
};

// remove the user's rows from PAST days' files — today's is left for
// dnsdist to update itself.
// Only *.stats names without a leading dot, sorted; a file with no
// matching row is untouched; the rewrite keeps rows newline-terminated
// (empty → empty file). Both the 'acct/user/profile' and the legacy
// 'acct_user/profile' row keys match.
export const statsDrop = (
  ctx: ServerContext,
  acct: string,
  user: string,
  nowMs: number,
  profileRe = '[a-z0-9]+',
): void => {
  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return; // unreadable dir → nothing to do
  }

  const todayName = `${formatLocalDate(nowMs)}.stats`;
  const re = new RegExp(`^${userKeyAlt(acct, user)}/${profileRe} `);
  const files = names
    .filter((n) => n.endsWith('.stats') && !n.startsWith('.'))
    .sort(compareStrings);

  for (const name of files) {
    if (name === todayName) {
      continue; // today's file is never rewritten
    }

    const path = `${ctx.statsDir}/${name}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // missing/unreadable → skipped
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop(); // a trailing newline is not an empty record
    }

    if (!lines.some((l) => re.test(l))) {
      continue; // no matching row → file untouched
    }

    const kept = lines.filter((l) => !re.test(l));
    atomicWrite(path, kept.length === 0 ? '' : `${kept.join('\n')}\n`, 0o644);
  }
};

export const threatDrop = (
  ctx: ServerContext,
  acct: string,
  user: string,
  nowMs: number,
  profileRe = '[a-z0-9]+',
): void => {
  let names: string[];
  try {
    names = readdirSync(ctx.threatsDir);
  } catch {
    return;
  }
  const todayName = `${formatLocalDate(nowMs)}.log`;
  const re = new RegExp(
    `^\\d\\d:\\d\\d:\\d\\d ${userKeyAlt(acct, user)} ${profileRe} `,
  );
  const files = names
    .filter((n) => n.endsWith('.log') && !n.startsWith('.'))
    .sort(compareStrings);

  for (const name of files) {
    if (name === todayName) {
      continue;
    }

    const path = `${ctx.threatsDir}/${name}`;
    const text = readIfExists(path);
    if (text === null) {
      continue;
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }

    if (!lines.some((l) => re.test(l))) {
      continue;
    }

    const kept = lines.filter((l) => !re.test(l));
    atomicWrite(path, kept.length === 0 ? '' : `${kept.join('\n')}\n`, 0o644);
  }
};

// `/run/dnsdist/doh` — dnsdist's per-minute DoH request buckets plus the
// last hit (`last=<epoch>` then one `<minute-epoch>=<count>` line each,
// 24 h window, maintenance()-written). `last=0` reads as never.
export const dohDump = (
  text: string,
): { buckets: Map<number, number>; lastTs: number | null } => {
  let lastTs: number | null = null;
  const buckets = new Map<number, number>();

  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('last=')) {
      const v = parseLeadingNumber(t.slice(5));
      lastTs = v === 0 ? null : v;
      continue;
    }
    const m = /^(\d+)=(\d+)$/.exec(t);
    if (m !== null) {
      buckets.set(Number(m[1]), Number(m[2]));
    }
  }
  return { buckets, lastTs };
};

// the new-request count since `prev` (a bucket only grows while its
// minute is live; a key dropped by the 24 h rotation is forgotten).
// A drop while the key stays means a dnsdist restart — `dohb` is
// in-memory — so the lower count is all new requests, not a negative.
// `prev` mutates to the new snapshot — live's per-window poll.
export const dohDelta = (prev: Map<number, number>, text: string): number => {
  const { buckets } = dohDump(text);
  let d = 0;

  for (const [m, n] of buckets) {
    const old = prev.get(m) ?? 0;
    d += n >= old ? n - old : n;
    prev.set(m, n);
  }

  for (const m of prev.keys()) {
    if (!buckets.has(m)) {
      prev.delete(m);
    }
  }

  return d;
};
