import { buildDohUrl, buildMobileconfigUrl } from './doh.ts';

// adds comma separators to digit groups, even when they appear inside other text.
export const formatThousands = (value: number | string): string => {
  return String(value).replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ',');
};

export const formatShortNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    return '0';
  }
  if (value >= 1000) {
    return formatFixedDecimals(value / 1000, 1) + 'k';
  }
  return String(Math.trunc(value));
};

// rounds to fixed decimals. exact half values round to the nearest even digit.
export const formatFixedDecimals = (value: number, digits: number): string => {
  const scale = 10 ** digits;
  const scaled = Math.abs(value) * scale;
  const lower = Math.floor(scaled);
  const fraction = scaled - lower;
  let rounded = lower;
  if (fraction > 0.5 || (fraction === 0.5 && lower % 2 !== 0)) {
    rounded = lower + 1;
  }
  const sign = value < 0 ? '-' : '';
  return `${sign}${(rounded / scale).toFixed(digits)}`;
};

export const pluralForm = (
  count: number,
  singular: string,
  plural: string,
): string => {
  return count === 1 ? singular : plural;
};

export const formatQpsLimit = (limit: string | undefined): string => {
  return limit === undefined ? 'none' : `${limit} qps`;
};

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

export const padLeft = (value: string | number, width: number): string => {
  return String(value).padStart(width, ' ');
};

export const padRight = (value: string | number, width: number): string => {
  return String(value).padEnd(width, ' ');
};

export const joinOrDash = (items: string[], separator: string): string => {
  return items.length === 0 ? '-' : items.join(separator);
};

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

export const formatDateDaysAgo = (
  days: number,
  nowMilliseconds: number,
): string => {
  return formatLocalDate(nowMilliseconds - days * 86400000);
};

export const formatLocalIsoDateTime = (milliseconds: number): string => {
  const date = new Date(milliseconds);
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absoluteOffset = Math.abs(offsetMinutes);
  const offsetHours = String(Math.floor(absoluteOffset / 60)).padStart(2, '0');
  const offsetMinutesPart = String(absoluteOffset % 60).padStart(2, '0');
  return `${formatLocalDate(milliseconds)}T${formatLocalTime(milliseconds)}:${padTwoDigits(date.getSeconds())}${sign}${offsetHours}:${offsetMinutesPart}`;
};

export const parseLeadingNumber = (text: string): number => {
  const match =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(text);
  return match ? Number(match[1]) : 0;
};

export const compareStrings = (left: string, right: string): number => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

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

// ties break in reverse string order.
export const sortByNumberDescending = (
  rows: { line: string; num: number }[],
): void => {
  rows.sort((left, right) => {
    const numberOrder = right.num - left.num;
    if (numberOrder !== 0) {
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

export const countAndSortValues = (
  values: string[],
): { count: number; value: string }[] => {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  const rows = [...counts.entries()].map(([value, count]) => ({
    count,
    value,
  }));
  rows.sort((left, right) => {
    const countOrder = right.count - left.count;
    if (countOrder !== 0) {
      return countOrder;
    }
    return compareStrings(right.value, left.value);
  });

  return rows;
};

export const splitOutputLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
};

// splits a whitespace-separated line. the last field keeps the rest of the line.
export const splitFields = (line: string, fieldCount: number): string[] => {
  const trimmed = line.trim();
  const parts = trimmed === '' ? [] : trimmed.split(/\s+/);

  const fields: string[] = [];
  for (let index = 0; index < fieldCount; index++) {
    if (index === fieldCount - 1) {
      fields.push(parts.slice(index).join(' '));
      continue;
    }
    if (index < parts.length) {
      fields.push(parts[index]);
    } else {
      fields.push('');
    }
  }

  return fields;
};

// keep the first three lines free of credentials; add-user prints only those.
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

export const updatedProfileLines = (
  profileName: string,
  certificateEndDate: string,
): string[] => {
  return [
    `profile updated for ${profileName}`,
    `certificate valid until: ${certificateEndDate}`,
  ];
};

export const limitLine = (userName: string, qpsLimit: string): string => {
  return `limit for ${userName}: ${qpsLimit} qps per profile`;
};

export const windowLabel = (
  sinceSeconds: number,
  nowSeconds: number,
): string => {
  return sinceSeconds > nowSeconds - 86400
    ? `since ${formatLocalTime(sinceSeconds * 1000)}`
    : '24h';
};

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

  let age = 'unknown';
  if (lists.ageSec !== null) {
    age = `${Math.trunc(lists.ageSec / 3600)}h ago`;
  }

  let domains = '';
  if (lists.domains !== null) {
    domains = `${formatFixedDecimals(lists.domains / 1000000, 1)}M domains · `;
  }

  let row = `${age} · ${domains}fetch ${lists.ok}/${lists.total}`;
  if (lists.failed > 0) {
    row += ` · ${lists.failed} failed`;
  }
  if (lists.stale > 0) {
    row += ` · ${lists.stale} stale`;
  }
  return row;
};

export const formatBundleStatus = (status: string, version: number): string => {
  return status === 'unchanged' ? 'unchanged' : `v${version}`;
};

export const blocklistSummary = (stats: {
  files: number;
  missing: number;
  names: number;
  skipped: number;
}): string => {
  return (
    `blocklist.cdb: ${stats.names} names ` +
    `(${stats.files} files, ${stats.missing} missing, ${stats.skipped} skipped)`
  );
};

export const normalizeEmail = (email: string): string => {
  return email.trim().toLowerCase();
};
