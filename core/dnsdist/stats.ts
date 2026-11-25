// core/dnsdist/stats.ts — port of stats: the daily query counts dnsdist writes
// to /var/lib/nxd-stats/YYYY-MM-DD.stats (lines "<user>/<profile> <q> <b>",
// plus "_all"). stats_drop (the writer side) lands with its first caller
// (del-profile/set-stats). S3 adds the file-name matchers, the all-time
// _all sum and the 90-day trim (trim-stats).
import { readdirSync, unlinkSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import { awkNum, cmpStr, daysAgoYmd, localYmd } from '../pure/format.ts';
import { atomicWrite, isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface StatDayFile {
  day: number; // days before today (0 = today)
  path: string;
  ymd: string;
}

// the per-day -r file list for today and the days before
// in ascending age order (today first).
export const statsDayFiles = (
  ctx: ServerContext,
  days: number,
  nowMs: number,
): StatDayFile[] => {
  const out: StatDayFile[] = [];
  for (let i = 0; i < days; i++) {
    const ymd = daysAgoYmd(i, nowMs);
    const path = `${ctx.statsDir}/${ymd}.stats`;
    if (isReadableFile(path)) {
      out.push({ day: i, path, ymd });
    }
  }
  return out;
};

// today's dnsdist
// totals: today's stats file's `_all` row, fields $2/$3 through the
// ${SQ:-0}/awk numeric coercion (missing file or row → 0/0).
export const todayTotals = (ctx: ServerContext, nowMs: number): StatTotals => {
  const todayFiles = statsDayFiles(ctx, 1, nowMs);
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];
  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');
  const statF = allLine?.trim().split(/\s+/) ?? [];
  return { blocked: awkNum(statF[2] ?? ''), queries: awkNum(statF[1] ?? '') };
};

// awk 'NF == 3 { q[$1] += $2; b[$1] += $3 }'. awk splits
// fields on whitespace runs and coerces numbers from the leading numeric
// prefix; both are mirrored (awkNum).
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
      cur.queries += awkNum(f[1]);
      cur.blocked += awkNum(f[2]);
      sums.set(f[0], cur);
    }
  }
  return sums;
};

// grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.stats$':
// strict digit shape (FIRST-day detection; ls output is name-only, dirs
// count too).
export const isStatsDayName = (name: string): boolean => {
  return /^\d{4}-\d{2}-\d{2}\.stats$/.test(name);
};

// The bash glob ????-??-??.stats:
// exactly 16 chars, '-' at index 4 and 7, '.stats' tail; '?' matches any
// char — a dirent name cannot contain '/'.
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

// cat <glob> | awk '$1 == "_all" { q += $2; b += $3 }
// END { print q + 0, b + 0 }'. Differences from statsSum: no NF==3 check
// (any line whose first field is _all counts $2/$3), all glob-matched
// files concatenated as ONE awk stream (a missing trailing newline merges
// the last record of one file with the first of the next), glob order is
// the shell's sorted order.
export const statsAllTime = (ctx: ServerContext): StatTotals => {
  const out: StatTotals = { blocked: 0, queries: 0 };
  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return out; // cat on a missing dir: error suppressed, awk prints 0 0
  }
  let text = '';
  for (const name of names.filter(isStatsGlobName).sort(cmpStr)) {
    text += readIfExists(`${ctx.statsDir}/${name}`) ?? '';
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  for (const line of lines) {
    const f = line.split(/\s+/).filter((s) => s !== '');
    if (f[0] === '_all') {
      out.queries += awkNum(f[1] ?? '');
      out.blocked += awkNum(f[2] ?? '');
    }
  }
  return out;
};

// daily retention: per-profile rows 90 days; the
// service total (_all) is kept (one anonymous line per day).
export const trimStats = (ctx: ServerContext, nowMs: number): void => {
  const keepRows = daysAgoYmd(90, nowMs);
  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return; // empty glob → the [ -e "$f" ] guard skips everything
  }
  for (const name of names.filter(isStatsGlobName).sort(cmpStr)) {
    if (cmpStr(name.slice(0, 10), keepRows) >= 0) {
      continue;
    }
    const path = `${ctx.statsDir}/${name}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // grep exit 2 on unreadable/dir → the if guard skips it
    }
    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    // grep -qv '^_all ' — any record not starting "_all " rewrites the file
    if (!lines.some((l) => !l.startsWith('_all '))) {
      continue;
    }
    const kept = lines.filter((l) => l.startsWith('_all '));
    // grep '^_all ' > tmp; cat tmp > f — kept lines each with a newline,
    // empty result leaves an empty file (grep's || true). Atomic: a
    // crash mid-write never leaves a truncated day file.
    atomicWrite(path, kept.length === 0 ? '' : `${kept.join('\n')}\n`, 0o644);
  }
  // /var/lib/nxd-threats/<date>.log: the queried names expire with the
  // same 90-day window — whole files, nothing kept inside them.
  let threats: string[];
  try {
    threats = readdirSync(ctx.threatsDir);
  } catch {
    return;
  }
  for (const name of threats) {
    if (
      /^\d{4}-\d{2}-\d{2}\.log$/.test(name) &&
      cmpStr(name.slice(0, 10), keepRows) < 0
    ) {
      try {
        unlinkSync(`${ctx.threatsDir}/${name}`);
      } catch {
        // unreadable entry → leave it; the file is data, not a crash cause
      }
    }
  }
};

// stats_drop <user> [profile]: remove the user's rows
// from PAST days' files (today's is left for dnsdist to update itself).
// The glob is "$STATS_DIR"/*.stats — ends .stats, never a leading dot,
// shell-sorted; [ -e ] + today guards, grep -qE decides, grep -vE > tmp;
// cat tmp > f rewrites (kept lines newline-terminated, empty → empty file).
export const statsDrop = (
  ctx: ServerContext,
  user: string,
  nowMs: number,
  profileRe = '[a-z0-9]+',
): void => {
  let names: string[];
  try {
    names = readdirSync(ctx.statsDir);
  } catch {
    return; // empty glob → the [ -e "$f" ] guard never fires
  }
  const todayName = `${localYmd(nowMs)}.stats`;
  const re = new RegExp(`^${user}/${profileRe} `);
  const files = names
    .filter((n) => n.endsWith('.stats') && !n.startsWith('.'))
    .sort(cmpStr);
  for (const name of files) {
    if (name === todayName) {
      continue; // [ "$f" != "$STATS_TODAY" ]
    }
    const path = `${ctx.statsDir}/${name}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // grep exit 2 (missing/unreadable/dir) → -q fails → skip
    }
    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop(); // a trailing newline is not an empty record
    }
    if (!lines.some((l) => re.test(l))) {
      continue; // grep -qE: no matching row → file untouched
    }
    const kept = lines.filter((l) => !re.test(l));
    atomicWrite(path, kept.length === 0 ? '' : `${kept.join('\n')}\n`, 0o644);
  }
};

export const threatDrop = (
  ctx: ServerContext,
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
  const todayName = `${localYmd(nowMs)}.log`;
  const re = new RegExp(`^\\d\\d:\\d\\d:\\d\\d ${user} ${profileRe} `);
  const files = names
    .filter((n) => n.endsWith('.log') && !n.startsWith('.'))
    .sort(cmpStr);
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
      const v = awkNum(t.slice(5));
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
