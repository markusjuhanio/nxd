// Output formatting helpers shared by the commands. Pure: no node: imports.
// Expected outputs are pinned by tests/core/pure/format.test.ts.

import { dohUrl, MOBILECONFIG_FILE } from './doh.ts';

// thousands separators: insert a comma wherever a digit is followed by
// whole groups of three digits to the run's end. The (?<=\d) lookbehind
// keeps the "prefix ends in a digit" rule — a letter before the run
// (abc123) gets no comma.
export const fmt = (value: number | string): string => {
  return String(value).replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ',');
};

// n>=1000 → one decimal of n/1000 with a 'k' suffix, else the truncated
// integer. Non-finite input renders '0'.
export const kfmt = (n: number): string => {
  if (!Number.isFinite(n)) {
    return '0';
  }
  if (n >= 1000) {
    return fmtF(n / 1000, 1) + 'k';
  }
  return String(Math.trunc(n));
};

// fixed-decimal rounding: round half to EVEN on exact .5 ties — 12.5 at
// zero digits is "12" but 13.5 is "14". Math.round and toFixed break ties
// away from zero, which disagrees on exact-tie inputs (12.5, 1.25 …).
export const fmtF = (x: number, digits: number): string => {
  const scale = 10 ** digits;
  const scaled = Math.abs(x) * scale;
  const fl = Math.floor(scaled);
  const diff = scaled - fl;
  const r = diff > 0.5 ? fl + 1 : diff < 0.5 ? fl : fl % 2 === 0 ? fl : fl + 1;
  return `${x < 0 ? '-' : ''}${(r / scale).toFixed(digits)}`;
};

export const pl = (count: number, one: string, many: string): string => {
  return count === 1 ? one : many;
};

// The "no limit" rendering shared by the show-* commands:
// undefined → 'none', else 'N qps'.
export const qpsText = (limit: string | undefined): string => {
  return limit === undefined ? 'none' : `${limit} qps`;
};

// compact age: <120 s, <2 h minutes, <2 d hours, else days; division
// truncates toward zero.
export const ago = (seconds: number): string => {
  const s = Math.trunc(seconds);
  if (s < 60) {
    return `${s}s`;
  }
  if (s < 3600) {
    return `${Math.trunc(s / 60)}m`;
  }
  if (s < 86400) {
    return `${Math.trunc(s / 3600)}h`;
  }
  return `${Math.trunc(s / 86400)}d`;
};

// fixed-width fields used by the row helpers: pad to a minimum width,
// never truncate.
export const padLeft = (value: string | number, width: number): string => {
  return String(value).padStart(width, ' ');
};

export const padRight = (value: string | number, width: number): string => {
  return String(value).padEnd(width, ' ');
};

// the "no data" dash renderers the check/scan commands share. strOrDash
// maps '' to '-' too — sites that must let '' through keep `?? '-'`.
export const numOrDash = (value: null | number, prefix = ''): string => {
  return value === null ? '-' : `${prefix}${value}`;
};

export const strOrDash = (value: null | string | undefined): string => {
  return value === null || value === undefined || value === '' ? '-' : value;
};

export const joinOrDash = (items: string[], sep: string): string => {
  return items.length === 0 ? '-' : items.join(sep);
};

// Local-time date formats. JS Date uses the system TZ; the year is padded
// to 4 digits.
const pad2 = (n: number): string => {
  return String(n).padStart(2, '0');
};

// local date as YYYY-MM-DD
export const localYmd = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

// local time as HH:MM
export const localHm = (ms: number): string => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// local datetime as YYYY-MM-DD HH:MM:SS
export const localYmdHms = (ms: number): string => {
  const d = new Date(ms);
  return `${localYmd(ms)} ${localHm(ms)}:${pad2(d.getSeconds())}`;
};

// now minus N*86400 s, formatted as the local date of that instant.
export const daysAgoYmd = (days: number, nowMs: number): string => {
  return localYmd(nowMs - days * 86400000);
};

// ISO 8601 local time, seconds precision, numeric zone offset:
// 2026-11-14T15:04:05+03:00.
export const isoLocal = (ms: number): string => {
  const d = new Date(ms);
  const offMin = -d.getTimezoneOffset(); // minutes east of UTC
  const sign = offMin < 0 ? '-' : '+';
  const abs = Math.abs(offMin);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');
  return `${localYmd(ms)}T${localHm(ms)}:${pad2(d.getSeconds())}${sign}${oh}:${om}`;
};

// numeric coercion of a field: leading numeric prefix, else 0.
// Shared by the stats parsers and the check readers.
export const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};

// Byte-order (C locale) string compare for the [a-z0-9_/] id charset.
export const cmpStr = (a: string, b: string): number => {
  return a < b ? -1 : a > b ? 1 : 0;
};

// The flat key shapes every non-relational consumer shares: the
// acct/user[/profile] slash form in users.cdb aliases, config.cdb
// keys, dnsdist tags/counters, stats/threat/debug file keys and CLI
// output. The legacy underscore helpers exist only so the stats and
// threat readers can match the old account_name keys during the
// 90-day retention window.
export const userKey = (acct: string, user: string): string => {
  return `${acct}/${user}`;
};

export const profileKey = (
  acct: string,
  user: string,
  profile: string,
): string => {
  return `${acct}/${user}/${profile}`;
};

export const legacyUserKey = (acct: string, user: string): string => {
  return `${acct}_${user}`;
};

export const legacyProfileKey = (
  acct: string,
  user: string,
  profile: string,
): string => {
  return `${acct}_${user}/${profile}`;
};

// numeric-descending sort on the leading number of "num rest" lines; ties
// fall to a whole-line compare, also descending.
export const sortNumDesc = (rows: { line: string; num: number }[]): void => {
  rows.sort(
    (a, b) => b.num - a.num || (a.line < b.line ? 1 : a.line > b.line ? -1 : 0),
  );
};

// count each value, then order count-descending with the same
// whole-line-descending tiebreak sortNumDesc gives (check-details).
export const countList = (values: string[]): { n: number; v: string }[] => {
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }

  const rows = [...counts.entries()].map(([v, n]) => ({
    line: `${n} ${v}`,
    n,
    num: n,
    v,
  }));

  sortNumDesc(rows);

  return rows.map(({ n, v }) => ({ n, v }));
};

// whitespace field splitting for space-separated output lines: whitespace
// runs collapse, leading/trailing blanks are ignored, and the LAST variable
// receives the rest of the line (internal blanks kept).
export const readFields = (line: string, vars: number): string[] => {
  const trimmed = line.trim();
  const parts = trimmed === '' ? [] : trimmed.split(/\s+/);

  const out: string[] = [];
  for (let i = 0; i < vars; i++) {
    if (i === vars - 1) {
      out.push(parts.slice(i).join(' '));
    } else {
      out.push(i < parts.length ? parts[i] : '');
    }
  }

  return out;
};

// the six output lines after a successful add. add-profile prints all
// of them; add-user prints only the first three — the DoH/DoT/download
// URLs stay hidden and `show links` points at show-profile. The DoH URL
// is the profile's SNI.
export const addedProfileLines = (p: {
  acct: string;
  dlPath: string;
  domain: string;
  dotResult: string;
  httpCode: number;
  profile: string;
  sniHost: string;
  user: string;
}): string[] => {
  return [
    `profile ${p.profile} added to user ${userKey(p.acct, p.user)}`,
    `DoH test: HTTP ${p.httpCode} (expected 200)`,
    `DoT test: ${p.dotResult === '' ? 'FAIL' : p.dotResult}`,
    `DoH:     ${dohUrl(p.sniHost)}`,
    `DoT:     ${p.sniHost}`,
    `profile: https://${p.domain}/${p.dlPath}/${MOBILECONFIG_FILE}`,
  ];
};

// the two lines after a successful re-render
// shared by update-profile, update-all-profiles and the two rotates that
// re-render inline.
export const updatedProfileLines = (
  prof: string,
  enddate: string,
): string[] => {
  return [`profile updated for ${prof}`, `certificate valid until: ${enddate}`];
};

// the user-limit line shared by `rate-limit <user> N`
// and add-user's post-create limit.
export const limitLine = (usr: string, qps: string): string => {
  return `limit for ${usr}: ${qps} qps per profile`;
};

// check-details — `since HH:MM` while the window
// start is inside 24 h, else '24h'.
export const windowLabel = (sinceSec: number, nowSec: number): string => {
  return sinceSec > nowSec - 86400
    ? `since ${localHm(sinceSec * 1000)}`
    : '24h';
};

// The whole `Lists` row value — check-all and check-details share it.
// Structural param: ListsStatus (core/checks/lists.ts) satisfies it.
export const listsRowText = (
  lists: {
    ageSec: number | null;
    domains: number | null;
    failed: number;
    ok: number;
    stale: number;
    total: number;
  } | null,
): string => {
  if (lists === null) {
    return 'unknown';
  }

  const age =
    lists.ageSec === null
      ? 'unknown'
      : `${Math.trunc(lists.ageSec / 3600)}h ago`;
  const domains =
    lists.domains === null
      ? ''
      : `${fmtF(lists.domains / 1000000, 1)}M domains · `;

  return (
    `${age} · ${domains}fetch ${lists.ok}/${lists.total}` +
    (lists.failed > 0 ? ` · ${lists.failed} failed` : '') +
    (lists.stale > 0 ? ` · ${lists.stale} stale` : '')
  );
};

// the `blocklist.cdb: …` line both commands print — the counters show a
// list that degraded to unparseable lines instead of hiding it.
// Structural param: BlocklistStats (core/lists/blocklist.ts) satisfies it.
export const blocklistSummary = (stats: {
  files: number;
  missing: number;
  names: number;
  skipped: number;
}): string =>
  `blocklist.cdb: ${stats.names} names ` +
  `(${stats.files} files, ${stats.missing} missing, ${stats.skipped} skipped)`;
