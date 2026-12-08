// Output formatting helpers shared by the commands. This file must not
// import node: modules. Tests pin the exact output strings.

import { buildDohUrl, buildMobileconfigUrl } from './doh.ts';

// Add comma separators to digit groups. The rule works on the digits only,
// even when they appear inside other text.
export const formatThousands = (value: number | string): string => {
  return String(value).replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ',');
};

// Format large numbers in thousands with one decimal and a k suffix.
// Values below 1000 are whole numbers. Non-finite input becomes 0.
export const formatShortNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    return '0';
  }
  if (value >= 1000) {
    return formatFixedDecimals(value / 1000, 1) + 'k';
  }
  return String(Math.trunc(value));
};

// Round to a fixed number of decimals. Exact half values round to the
// nearest even digit: 12.5 becomes 12 and 13.5 becomes 14 at zero digits.
export const formatFixedDecimals = (value: number, digits: number): string => {
  const scale = 10 ** digits;
  const scaled = Math.abs(value) * scale;
  const lower = Math.floor(scaled);
  const fraction = scaled - lower;
  let rounded = lower;
  if (fraction > 0.5 || (fraction === 0.5 && lower % 2 !== 0)) {
    rounded = lower + 1;
  }
  return `${value < 0 ? '-' : ''}${(rounded / scale).toFixed(digits)}`;
};

export const pluralForm = (
  count: number,
  singular: string,
  plural: string,
): string => {
  return count === 1 ? singular : plural;
};

// Format a query-rate limit. No stored limit is "none"; a stored zero is
// still a real limit and prints "0 qps".
export const formatQpsLimit = (limit: string | undefined): string => {
  return limit === undefined ? 'none' : `${limit} qps`;
};

// Format a duration compactly: seconds under one minute, minutes under one
// hour, hours under one day, then days.
export const formatAge = (seconds: number): string => {
  const wholeSeconds = Math.trunc(seconds);
  if (wholeSeconds < 60) {
    return `${wholeSeconds}s`;
  }
  if (wholeSeconds < 3600) {
    return `${Math.trunc(wholeSeconds / 60)}m`;
  }
  if (wholeSeconds < 86400) {
    return `${Math.trunc(wholeSeconds / 3600)}h`;
  }
  return `${Math.trunc(wholeSeconds / 86400)}d`;
};

// Pad to a minimum width. Longer values are not cut.
export const padLeft = (value: string | number, width: number): string => {
  return String(value).padStart(width, ' ');
};

export const padRight = (value: string | number, width: number): string => {
  return String(value).padEnd(width, ' ');
};

// Shared empty-value rendering for check and scan output. stringOrDash also
// treats an empty string as missing; callers that need to keep empty strings
// use `?? '-'` directly.
export const numberOrDash = (value: null | number, prefix = ''): string => {
  return value === null ? '-' : `${prefix}${value}`;
};

export const stringOrDash = (value: null | string | undefined): string => {
  if (value === null || value === undefined || value === '') {
    return '-';
  }
  return value;
};

export const joinOrDash = (items: string[], separator: string): string => {
  return items.length === 0 ? '-' : items.join(separator);
};

// Date and time helpers use the system's local time zone. Years are padded
// to four digits.
const padTwoDigits = (value: number): string => {
  return String(value).padStart(2, '0');
};

export const formatLocalDate = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  return `${String(date.getFullYear()).padStart(4, '0')}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}`;
};

export const formatLocalTime = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  return `${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`;
};

export const formatLocalDateTime = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  return `${formatLocalDate(milliseconds)} ${formatLocalTime(milliseconds)}:${padTwoDigits(date.getSeconds())}`;
};

// Return the local date exactly N days before the given instant. The shift
// uses 24-hour periods, not calendar boundaries.
export const formatDateDaysAgo = (
  days: number,
  nowMilliseconds: number,
): string => {
  return formatLocalDate(nowMilliseconds - days * 86400000);
};

// Format local time in ISO 8601 form with seconds and numeric zone offset.
export const formatLocalIsoDateTime = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absoluteOffset = Math.abs(offsetMinutes);
  const offsetHours = String(Math.floor(absoluteOffset / 60)).padStart(2, '0');
  const offsetMinutesPart = String(absoluteOffset % 60).padStart(2, '0');
  return `${formatLocalDate(milliseconds)}T${formatLocalTime(milliseconds)}:${padTwoDigits(date.getSeconds())}${sign}${offsetHours}:${offsetMinutesPart}`;
};

// Parse the number at the start of a text field. Return 0 when the field
// does not start with a number.
export const parseLeadingNumber = (text: string): number => {
  const match =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(text);
  return match ? Number(match[1]) : 0;
};

// Compare key strings in plain character order for the lowercase key
// characters this project uses.
export const compareStrings = (left: string, right: string): number => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

// These key shapes are shared by generated CDB records, dnsdist counters,
// statistics files and command output. The underscore forms are needed only
// for older statistics and threat-log keys still inside their retention window.
export const userKey = (account: string, user: string): string => {
  return `${account}/${user}`;
};

export const profileKey = (
  account: string,
  user: string,
  profile: string,
): string => {
  return `${account}/${user}/${profile}`;
};

export const legacyUserKey = (account: string, user: string): string => {
  return `${account}_${user}`;
};

export const legacyProfileKey = (
  account: string,
  user: string,
  profile: string,
): string => {
  return `${account}_${user}/${profile}`;
};

// Sort rows by number, largest first. Rows with equal numbers are ordered
// by their whole text in reverse order.
export const sortByNumberDescending = (
  rows: { line: string; num: number }[],
): void => {
  rows.sort((left, right) => {
    const numberOrder = right.num - left.num;
    if (numberOrder) {
      return numberOrder;
    }
    if (left.line < right.line) {
      return 1;
    }
    if (left.line > right.line) {
      return -1;
    }
    return 0;
  });
};

// Count repeated values, highest count first. Ties use reverse text order.
export const countAndSortValues = (
  values: string[],
): { count: number; value: string }[] => {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const rows = [...counts.entries()].map(([value, count]) => ({
    count,
    line: `${count} ${value}`,
    num: count,
    value,
  }));

  sortByNumberDescending(rows);

  return rows.map((row) => ({ count: row.count, value: row.value }));
};

// Split newline-terminated command output into lines. One trailing
// newline ends the last line instead of adding an empty one.
export const splitOutputLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
};

// Split a whitespace-separated line. The last requested field keeps the
// rest of the line, including its internal spaces.
export const splitFields = (line: string, fieldCount: number): string[] => {
  const trimmed = line.trim();
  const parts = trimmed === '' ? [] : trimmed.split(/\s+/);

  const fields: string[] = [];
  for (let index = 0; index < fieldCount; index++) {
    if (index === fieldCount - 1) {
      fields.push(parts.slice(index).join(' '));
    } else {
      fields.push(index < parts.length ? parts[index] : '');
    }
  }

  return fields;
};

// Output lines after a profile is added. add-profile prints all lines;
// add-user prints only the first three so the DoH, DoT and download URLs
// stay hidden. The DoH URL uses the profile's SNI host.
export const addedProfileLines = (profileInfo: {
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
    `profile ${profileInfo.profile} added to user ${userKey(profileInfo.acct, profileInfo.user)}`,
    `DoH test: HTTP ${profileInfo.httpCode} (expected 200)`,
    `DoT test: ${profileInfo.dotResult === '' ? 'FAIL' : profileInfo.dotResult}`,
    `DoH:     ${buildDohUrl(profileInfo.sniHost)}`,
    `DoT:     ${profileInfo.sniHost}`,
    `profile: ${buildMobileconfigUrl(profileInfo.domain, profileInfo.dlPath)}`,
  ];
};

// Output lines after a profile is rendered again. Shared by update-profile,
// update-all-profiles and the rotate commands that render inline.
export const updatedProfileLines = (
  profileName: string,
  certificateEndDate: string,
): string[] => {
  return [
    `profile updated for ${profileName}`,
    `certificate valid until: ${certificateEndDate}`,
  ];
};

// Output line for setting a user's per-profile query-rate limit.
export const limitLine = (userName: string, qpsLimit: string): string => {
  return `limit for ${userName}: ${qpsLimit} qps per profile`;
};

// Format the start of a 24-hour reporting window. Inside the window it is
// "since HH:MM"; at or beyond 24 hours it is "24h".
export const windowLabel = (
  sinceSeconds: number,
  nowSeconds: number,
): string => {
  return sinceSeconds > nowSeconds - 86400
    ? `since ${formatLocalTime(sinceSeconds * 1000)}`
    : '24h';
};

// Build the whole Lists row shared by check-all and check-details.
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
      : `${formatFixedDecimals(lists.domains / 1000000, 1)}M domains · `;

  return (
    `${age} · ${domains}fetch ${lists.ok}/${lists.total}` +
    (lists.failed > 0 ? ` · ${lists.failed} failed` : '') +
    (lists.stale > 0 ? ` · ${lists.stale} stale` : '')
  );
};

// Format a bundle-publish result for the `bundle: …` line: the new
// version, or 'unchanged' when the inputs moved nothing.
export const formatBundleStatus = (status: string, version: number): string => {
  return status === 'unchanged' ? 'unchanged' : `v${version}`;
};

// Build the blocklist summary line. The counters make damaged list input
// visible instead of hiding skipped lines.
export const blocklistSummary = (stats: {
  files: number;
  missing: number;
  names: number;
  skipped: number;
}): string =>
  `blocklist.cdb: ${stats.names} names ` +
  `(${stats.files} files, ${stats.missing} missing, ${stats.skipped} skipped)`;
