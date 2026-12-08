// core/dnsdist/stats.ts — the daily query counts dnsdist writes to
// /var/lib/nxd-stats/YYYY-MM-DD.stats. Each line is "<account>/<user>/<profile> <queries> <blocked>",
// plus the "_all" total. This module reads those files, matches their names,
// sums the all-time _all rows, drops one user's rows, and trims old files.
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

export interface StatsDayFile {
  date: string;
  daysAgo: number; // Days before today; 0 is today.
  path: string;
}

// Return the per-day file list for today and the requested days before it,
// in ascending age order (today first).
export const listStatsDayFiles = (
  context: ServerContext,
  days: number,
  nowMilliseconds: number,
): StatsDayFile[] => {
  const dayFiles: StatsDayFile[] = [];
  for (let daysAgo = 0; daysAgo < days; daysAgo++) {
    const date = formatDateDaysAgo(daysAgo, nowMilliseconds);
    const path = `${context.statsDir}/${date}.stats`;
    if (isReadableFile(path)) {
      dayFiles.push({ date, daysAgo, path });
    }
  }
  return dayFiles;
};

// Read today's dnsdist totals from today's stats file `_all` row. Fields 2
// and 3 are read as leading numbers; a missing file or row returns 0/0.
export const readTodayStatsTotals = (
  context: ServerContext,
  nowMilliseconds: number,
): StatsTotals => {
  const dayFiles = listStatsDayFiles(context, 1, nowMilliseconds);
  const todayFile = dayFiles.length === 0 ? undefined : dayFiles[0];

  const allStatsLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((line) => line.trim().split(/\s+/)[0] === '_all');

  const statFields = allStatsLine?.trim().split(/\s+/) ?? [];
  return {
    blocked: parseLeadingNumber(statFields[2] ?? ''),
    queries: parseLeadingNumber(statFields[1] ?? ''),
  };
};

// Sum query and blocked counts by key over the day files' three-field rows.
// Fields split on whitespace runs, and each count is read from the leading
// number in its field.
export const sumStatsByKey = (
  context: ServerContext,
  days: number,
  nowMilliseconds: number,
): Map<string, { blocked: number; queries: number }> => {
  const totalsByKey = new Map<string, { blocked: number; queries: number }>();
  for (const { path } of listStatsDayFiles(context, days, nowMilliseconds)) {
    const text = readIfExists(path);
    if (text === null) {
      continue;
    }

    for (const line of text.split('\n')) {
      const fields = line.split(/\s+/).filter((field) => field !== '');
      if (fields.length !== 3) {
        continue;
      }

      const currentTotals = totalsByKey.get(fields[0]) ?? {
        blocked: 0,
        queries: 0,
      };
      currentTotals.queries += parseLeadingNumber(fields[1]);
      currentTotals.blocked += parseLeadingNumber(fields[2]);
      totalsByKey.set(fields[0], currentTotals);
    }
  }
  return totalsByKey;
};

// Match the strict YYYY-MM-DD.stats digit shape. The directory listing is
// name-only, so directories with this name also count.
export const isStatsDayFileName = (name: string): boolean => {
  return /^\d{4}-\d{2}-\d{2}\.stats$/.test(name);
};

// Match the looser day-file shape used when scanning the directory: exactly
// 16 characters, '-' at indexes 4 and 7, and a '.stats' tail. The other
// positions accept any character.
export const isLooseStatsDayFileName = (name: string): boolean => {
  return (
    name.length === 16 &&
    name[4] === '-' &&
    name[7] === '-' &&
    name.endsWith('.stats')
  );
};

export interface StatsTotals {
  blocked: number;
  queries: number;
}

// Sum the all-time `_all` rows. This differs from sumStatsByKey: any line
// whose first field is `_all` counts fields 2 and 3, all matched files are
// concatenated as one stream (a missing trailing newline can merge the last
// record of one file with the first of the next), and files are read in
// sorted order.
export const readAllTimeStatsTotals = (context: ServerContext): StatsTotals => {
  const totals: StatsTotals = { blocked: 0, queries: 0 };
  let fileNames: string[];
  try {
    fileNames = readdirSync(context.statsDir);
  } catch {
    return totals; // A missing directory means zero totals.
  }

  let statsText = '';
  for (const fileName of fileNames
    .filter(isLooseStatsDayFileName)
    .sort(compareStrings)) {
    statsText += readIfExists(`${context.statsDir}/${fileName}`) ?? '';
  }

  const lines = statsText.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  for (const line of lines) {
    const fields = line.split(/\s+/).filter((field) => field !== '');
    if (fields[0] === '_all') {
      totals.queries += parseLeadingNumber(fields[1] ?? '');
      totals.blocked += parseLeadingNumber(fields[2] ?? '');
    }
  }
  return totals;
};

// Apply daily retention. Per-profile rows are kept for 90 days; the service
// total (_all) is kept longer as one anonymous line per day. The threat log
// files under /var/lib/nxd-threats expire with the same 90-day window.
export const trimStatsAndThreatLogs = (
  context: ServerContext,
  nowMilliseconds: number,
): void => {
  const retentionCutoffDate = formatDateDaysAgo(90, nowMilliseconds);

  let fileNames: string[];
  try {
    fileNames = readdirSync(context.statsDir);
  } catch {
    return; // An unreadable directory has nothing to trim.
  }

  for (const fileName of fileNames
    .filter(isLooseStatsDayFileName)
    .sort(compareStrings)) {
    if (compareStrings(fileName.slice(0, 10), retentionCutoffDate) >= 0) {
      continue;
    }

    const path = `${context.statsDir}/${fileName}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // An unreadable entry is skipped.
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }

    // A file whose rows are all "_all" is already fully trimmed.
    if (!lines.some((line) => !line.startsWith('_all '))) {
      continue;
    }

    const keptLines = lines.filter((line) => line.startsWith('_all '));
    // Kept lines each get a newline; an empty result leaves an empty file.
    // The write is atomic so a crash never leaves a truncated day file.
    atomicWrite(
      path,
      keptLines.length === 0 ? '' : `${keptLines.join('\n')}\n`,
      0o644,
    );
  }

  // /var/lib/nxd-threats/<date>.log: queried names expire with the same
  // 90-day window. Whole files are removed; nothing is kept inside them.
  let threatFileNames: string[];
  try {
    threatFileNames = readdirSync(context.threatsDir);
  } catch {
    return;
  }

  for (const fileName of threatFileNames) {
    if (
      /^\d{4}-\d{2}-\d{2}\.log$/.test(fileName) &&
      compareStrings(fileName.slice(0, 10), retentionCutoffDate) < 0
    ) {
      try {
        unlinkSync(`${context.threatsDir}/${fileName}`);
      } catch {
        // An unreadable entry stays; the file is data, not a crash cause.
      }
    }
  }
};

// Build the account-key alternation the row-drop matchers need: the current
// slash-separated account/user form plus the legacy underscore form that the
// 90-day retention window can still hold. Account and user names are
// [a-z0-9] by validation, so neither needs regex escaping.
const userKeyPattern = (account: string, user: string): string => {
  return `(?:${userKey(account, user)}|${legacyUserKey(account, user)})`;
};

// Remove one user's rows from past days' stats files; today's file is left
// for dnsdist to update itself. Only *.stats names without a leading dot are
// read, in sorted order. A file with no matching row is untouched. The
// rewrite keeps rows newline-terminated and writes an empty file when no
// rows remain. Both the current slash-separated key and the legacy
// underscore key match.
export const deleteUserStatsRows = (
  context: ServerContext,
  account: string,
  user: string,
  nowMilliseconds: number,
  profilePattern = '[a-z0-9]+',
): void => {
  let fileNames: string[];
  try {
    fileNames = readdirSync(context.statsDir);
  } catch {
    return; // An unreadable directory has nothing to do.
  }

  const todayFileName = `${formatLocalDate(nowMilliseconds)}.stats`;
  const rowPattern = new RegExp(
    `^${userKeyPattern(account, user)}/${profilePattern} `,
  );
  const matchingFileNames = fileNames
    .filter(
      (fileName) => fileName.endsWith('.stats') && !fileName.startsWith('.'),
    )
    .sort(compareStrings);

  for (const fileName of matchingFileNames) {
    if (fileName === todayFileName) {
      continue; // Today's file is never rewritten.
    }

    const path = `${context.statsDir}/${fileName}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // Missing or unreadable files are skipped.
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop(); // A trailing newline is not an empty record.
    }

    if (!lines.some((line) => rowPattern.test(line))) {
      continue; // No matching row means the file stays untouched.
    }

    const keptLines = lines.filter((line) => !rowPattern.test(line));
    atomicWrite(
      path,
      keptLines.length === 0 ? '' : `${keptLines.join('\n')}\n`,
      0o644,
    );
  }
};

// Remove one user's rows from past days' threat log files; today's file is
// left alone. Only *.log names without a leading dot are read, in sorted
// order. A file with no matching row is untouched.
export const deleteUserThreatLogLines = (
  context: ServerContext,
  account: string,
  user: string,
  nowMilliseconds: number,
  profilePattern = '[a-z0-9]+',
): void => {
  let fileNames: string[];
  try {
    fileNames = readdirSync(context.threatsDir);
  } catch {
    return;
  }
  const todayFileName = `${formatLocalDate(nowMilliseconds)}.log`;
  const rowPattern = new RegExp(
    `^\\d\\d:\\d\\d:\\d\\d ${userKeyPattern(account, user)} ${profilePattern} `,
  );
  const matchingFileNames = fileNames
    .filter(
      (fileName) => fileName.endsWith('.log') && !fileName.startsWith('.'),
    )
    .sort(compareStrings);

  for (const fileName of matchingFileNames) {
    if (fileName === todayFileName) {
      continue;
    }

    const path = `${context.threatsDir}/${fileName}`;
    const text = readIfExists(path);
    if (text === null) {
      continue;
    }

    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }

    if (!lines.some((line) => rowPattern.test(line))) {
      continue;
    }

    const keptLines = lines.filter((line) => !rowPattern.test(line));
    atomicWrite(
      path,
      keptLines.length === 0 ? '' : `${keptLines.join('\n')}\n`,
      0o644,
    );
  }
};

// Parse `/run/dnsdist/doh`: dnsdist's per-minute DoH request buckets plus the
// last hit (`last=<epoch>` then one `<minute-epoch>=<count>` line each, a
// 24-hour window written by maintenance()). `last=0` reads as never.
export const parseDohDump = (
  text: string,
): { buckets: Map<number, number>; lastTimestamp: number | null } => {
  let lastTimestamp: number | null = null;
  const buckets = new Map<number, number>();

  for (const line of text.split('\n')) {
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith('last=')) {
      const lastTimestampValue = parseLeadingNumber(trimmedLine.slice(5));
      lastTimestamp = lastTimestampValue === 0 ? null : lastTimestampValue;
      continue;
    }
    const bucketMatch = /^(\d+)=(\d+)$/.exec(trimmedLine);
    if (bucketMatch !== null) {
      buckets.set(Number(bucketMatch[1]), Number(bucketMatch[2]));
    }
  }
  return { buckets, lastTimestamp };
};

// Count the new DoH requests since `previousBuckets` and update it to the
// new snapshot; live's per-window poll passes the same map each time. A
// bucket only grows while its minute is live, and a key dropped by the
// 24-hour rotation is forgotten. If the count drops while the key stays,
// dnsdist restarted and its in-memory buckets reset, so the lower count is
// all new requests rather than a negative delta.
export const updateDohBucketsAndCountNewRequests = (
  previousBuckets: Map<number, number>,
  text: string,
): number => {
  const { buckets } = parseDohDump(text);
  let newRequests = 0;

  for (const [minute, count] of buckets) {
    const previousCount = previousBuckets.get(minute) ?? 0;
    newRequests += count >= previousCount ? count - previousCount : count;
    previousBuckets.set(minute, count);
  }

  for (const minute of previousBuckets.keys()) {
    if (!buckets.has(minute)) {
      previousBuckets.delete(minute);
    }
  }

  return newRequests;
};
