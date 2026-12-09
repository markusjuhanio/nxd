// Shared output formatting helpers.
// This file must not import node: modules.

import { buildDohUrl, buildMobileconfigUrl } from './doh.ts';

// Adds comma separators to digit groups, even when they appear inside other text.
export const formatThousands = (value: number | string): string => {
  return String(value).replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ',');
};

// Formats large numbers in thousands with one decimal and a k suffix.
// Values below 1000 are whole numbers, and non-finite input becomes 0.
export const formatShortNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    return '0';
  }
  if (value >= 1000) {
    return formatFixedDecimals(value / 1000, 1) + 'k';
  }
  return String(Math.trunc(value));
};

// Rounds to fixed decimals. Exact half values round to the nearest even digit.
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

// Formats a query-rate limit. A missing limit is "none"; zero is a real limit.
export const formatQpsLimit = (limit: string | undefined): string => {
  return limit === undefined ? 'none' : `${limit} qps`;
};

// Formats a duration compactly as seconds, minutes, hours or days.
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

// Pads to a minimum width without cutting longer values.
export const padLeft = (value: string | number, width: number): string => {
  return String(value).padStart(width, ' ');
};

export const padRight = (value: string | number, width: number): string => {
  return String(value).padEnd(width, ' ');
};

// Shared empty-value rendering for check and scan output. `stringOrDash` also
// treats an empty string as missing.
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

// Date and time helpers use the system's local time zone.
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

// Returns the local date exactly N 24-hour periods before the given instant.
export const formatDateDaysAgo = (
  days: number,
  nowMilliseconds: number,
): string => {
  return formatLocalDate(nowMilliseconds - days * 86400000);
};

// Formats local time in ISO 8601 form with seconds and numeric zone offset.
export const formatLocalIsoDateTime = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absoluteOffset = Math.abs(offsetMinutes);
  const offsetHours = String(Math.floor(absoluteOffset / 60)).padStart(2, '0');
  const offsetMinutesPart = String(absoluteOffset % 60).padStart(2, '0');
  return `${formatLocalDate(milliseconds)}T${formatLocalTime(milliseconds)}:${padTwoDigits(date.getSeconds())}${sign}${offsetHours}:${offsetMinutesPart}`;
};

// Parses the number at the start of a text field, or 0 when none starts it.
export const parseLeadingNumber = (text: string): number => {
  const match =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(text);
  return match ? Number(match[1]) : 0;
};

// Compares key strings in plain character order.
export const compareStrings = (left: string, right: string): number => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

// These key shapes are shared by CDB records, dnsdist counters, statistics
// files and command output. Underscore forms serve old keys in retention.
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

// Sorts rows by number, largest first; ties use reverse text order.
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

// Counts repeated values, highest count first; ties use reverse text order.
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

// Splits command output into lines; one trailing newline does not add an empty line.
export const splitOutputLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
};

// Splits a whitespace-separated line. The last field keeps the rest of the line.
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

// Output lines after a profile is added. `add-user` prints only the first
// three so the DoH, DoT and download URLs stay hidden.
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

// Output lines after a profile is rendered again.
export const updatedProfileLines = (
  profileName: string,
  certificateEndDate: string,
): string[] => {
  return [
    `profile updated for ${profileName}`,
    `certificate valid until: ${certificateEndDate}`,
  ];
};

// Output line for a user's per-profile query-rate limit.
export const limitLine = (userName: string, qpsLimit: string): string => {
  return `limit for ${userName}: ${qpsLimit} qps per profile`;
};

// Formats the start of a 24-hour reporting window.
export const windowLabel = (
  sinceSeconds: number,
  nowSeconds: number,
): string => {
  return sinceSeconds > nowSeconds - 86400
    ? `since ${formatLocalTime(sinceSeconds * 1000)}`
    : '24h';
};

// Builds the Lists row shared by check-all and check-details.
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

// Formats a bundle-publish result for the `bundle: …` line.
export const formatBundleStatus = (status: string, version: number): string => {
  return status === 'unchanged' ? 'unchanged' : `v${version}`;
};

// Builds the blocklist summary line, including counters for damaged input.
export const blocklistSummary = (stats: {
  files: number;
  missing: number;
  names: number;
  skipped: number;
}): string =>
  `blocklist.cdb: ${stats.names} names ` +
  `(${stats.files} files, ${stats.missing} missing, ${stats.skipped} skipped)`;
