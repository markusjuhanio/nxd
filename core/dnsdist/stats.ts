import { readdirSync, unlinkSync } from 'node:fs';

import type { ServerContext } from '../runtime/context.ts';

import {
  compareStrings,
  formatDateDaysAgo,
  formatLocalDate,
  parseLeadingNumber,
  splitOutputLines,
  userKey,
} from '../pure/format.ts';
import { atomicWrite, isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface StatsDayFile {
  date: string;
  daysAgo: number; // days before today; 0 is today.
  path: string;
}

// return the per-day file list for today and the requested days before it,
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

// read today's dnsdist totals from today's stats file `_all` row. fields 2,
// 3, and optional 4 are read as leading numbers; a missing file, row, or field
// returns 0.
export const readTodayStatsTotals = (
  context: ServerContext,
  nowMilliseconds: number,
): StatsTotals => {
  const dayFiles = listStatsDayFiles(context, 1, nowMilliseconds);
  const todayFile = dayFiles.length === 0 ? undefined : dayFiles[0];

  let todayText = '';
  if (todayFile !== undefined) {
    todayText = readIfExists(todayFile.path) ?? '';
  }
  const allStatsLine = todayText
    .split('\n')
    .find((line) => line.trim().split(/\s+/)[0] === '_all');

  const statFields = allStatsLine?.trim().split(/\s+/) ?? [];
  return {
    blocked: parseLeadingNumber(statFields[2] ?? ''),
    queries: parseLeadingNumber(statFields[1] ?? ''),
    threats: parseLeadingNumber(statFields[3] ?? ''),
  };
};

// sum query, blocked, and optional threat counts by key over the day files'
// three- or four-field rows. fields split on whitespace runs, and each count
// is read from the leading number in its field.
export const sumStatsByKey = (
  context: ServerContext,
  days: number,
  nowMilliseconds: number,
): Map<string, StatsTotals> => {
  const lines = listStatsDayFiles(context, days, nowMilliseconds).flatMap(
    ({ path }) => {
      const text = readIfExists(path);
      return text === null ? [] : text.split('\n');
    },
  );

  const totalsByKey = new Map<string, StatsTotals>();
  for (const line of lines) {
    const fields = line.split(/\s+/).filter((field) => field !== '');
    if (fields.length !== 3 && fields.length !== 4) {
      continue;
    }

    const currentTotals = totalsByKey.get(fields[0]) ?? {
      blocked: 0,
      queries: 0,
      threats: 0,
    };
    currentTotals.queries += parseLeadingNumber(fields[1]);
    currentTotals.blocked += parseLeadingNumber(fields[2]);
    currentTotals.threats += parseLeadingNumber(fields[3] ?? '');
    totalsByKey.set(fields[0], currentTotals);
  }
  return totalsByKey;
};

// match the strict YYYY-MM-DD.stats digit shape. the directory listing is
// name-only, so directories with this name also count.
export const isStatsDayFileName = (name: string): boolean => {
  return /^\d{4}-\d{2}-\d{2}\.stats$/.test(name);
};

// match the looser day-file shape used when scanning the directory: exactly
// 16 characters, '-' at indexes 4 and 7, and a '.stats' tail. the other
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
  threats: number;
}

// sum the all-time `_all` rows. this differs from sumStatsByKey: any line
// whose first field is `_all` counts fields 2, 3, and optional 4, all matched
// files are concatenated as one stream (a missing trailing newline can merge
// the last record of one file with the first of the next), and files are read
// in sorted order.
export const readAllTimeStatsTotals = (context: ServerContext): StatsTotals => {
  const totals: StatsTotals = { blocked: 0, queries: 0, threats: 0 };
  let fileNames: string[];
  try {
    fileNames = readdirSync(context.statsDir);
  } catch {
    return totals; // a missing directory means zero totals.
  }

  let statsText = '';
  for (const fileName of fileNames
    .filter(isLooseStatsDayFileName)
    .sort(compareStrings)) {
    statsText += readIfExists(`${context.statsDir}/${fileName}`) ?? '';
  }

  const lines = splitOutputLines(statsText);
  for (const line of lines) {
    const fields = line.split(/\s+/).filter((field) => field !== '');
    if (fields[0] === '_all') {
      totals.queries += parseLeadingNumber(fields[1] ?? '');
      totals.blocked += parseLeadingNumber(fields[2] ?? '');
      totals.threats += parseLeadingNumber(fields[3] ?? '');
    }
  }
  return totals;
};

// apply daily retention. per-profile rows are kept for 90 days; the service
// total (_all) is kept longer as one anonymous line per day. the threat log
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
    return; // an unreadable directory has nothing to trim.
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
      continue; // an unreadable entry is skipped.
    }

    const lines = splitOutputLines(text);

    // a file whose rows are all "_all" is already fully trimmed.
    if (!lines.some((line) => !line.startsWith('_all '))) {
      continue;
    }

    const keptLines = lines.filter((line) => line.startsWith('_all '));
    // kept lines each get a newline; an empty result leaves an empty file.
    // the write is atomic so a crash never leaves a truncated day file.
    atomicWrite(
      path,
      keptLines.length === 0 ? '' : `${keptLines.join('\n')}\n`,
      0o644,
    );
  }

  // /var/lib/nxd-threats/<date>.log: queried names expire with the same
  // 90-day window. whole files are removed; nothing is kept inside them.
  let threatFileNames: string[];
  try {
    threatFileNames = readdirSync(context.threatsDir);
  } catch {
    return;
  }

  for (const fileName of threatFileNames) {
    if (
      !/^\d{4}-\d{2}-\d{2}\.log$/.test(fileName) ||
      compareStrings(fileName.slice(0, 10), retentionCutoffDate) >= 0
    ) {
      continue;
    }

    try {
      unlinkSync(`${context.threatsDir}/${fileName}`);
    } catch {
      // an unreadable entry stays; the file is data, not a crash cause.
    }
  }
};

// remove the rows matching rowPattern from every past day file in
// dirPath; today's file is left alone. only names with the given
// extension and no leading dot are read, in sorted order. a file with
// no matching row is untouched; the rewrite keeps rows
// newline-terminated and writes an empty file when no rows remain.
const deleteMatchingRowsFromPastDayFiles = (
  dirPath: string,
  fileExtension: string,
  todayFileName: string,
  rowPattern: RegExp,
): void => {
  let fileNames: string[];
  try {
    fileNames = readdirSync(dirPath);
  } catch {
    return; // an unreadable directory has nothing to do.
  }

  const matchingFileNames = fileNames
    .filter(
      (fileName) =>
        fileName.endsWith(fileExtension) && !fileName.startsWith('.'),
    )
    .sort(compareStrings);

  for (const fileName of matchingFileNames) {
    if (fileName === todayFileName) {
      continue; // today's file is never rewritten.
    }

    const path = `${dirPath}/${fileName}`;
    const text = readIfExists(path);
    if (text === null) {
      continue; // missing or unreadable files are skipped.
    }

    const lines = splitOutputLines(text);
    if (!lines.some((line) => rowPattern.test(line))) {
      continue; // no matching row means the file stays untouched.
    }

    const keptLines = lines.filter((line) => !rowPattern.test(line));
    // kept lines each get a newline; an empty result leaves an empty
    // file. the write is atomic so a crash never leaves a truncated
    // day file.
    atomicWrite(
      path,
      keptLines.length === 0 ? '' : `${keptLines.join('\n')}\n`,
      0o644,
    );
  }
};

// remove one user's rows from past days' stats files; today's file is left
// for dnsdist to update itself. account and user names are [a-z0-9] by
// validation, so the key needs no regex escaping.
export const deleteUserStatsRows = (
  context: ServerContext,
  account: string,
  user: string,
  nowMilliseconds: number,
  profilePattern = '[a-z0-9]+',
): void => {
  deleteMatchingRowsFromPastDayFiles(
    context.statsDir,
    '.stats',
    `${formatLocalDate(nowMilliseconds)}.stats`,
    new RegExp(`^${userKey(account, user)}/${profilePattern} `),
  );
};

// remove one user's rows from past days' threat log files; today's file is
// left alone.
export const deleteUserThreatLogLines = (
  context: ServerContext,
  account: string,
  user: string,
  nowMilliseconds: number,
  profilePattern = '[a-z0-9]+',
): void => {
  deleteMatchingRowsFromPastDayFiles(
    context.threatsDir,
    '.log',
    `${formatLocalDate(nowMilliseconds)}.log`,
    new RegExp(
      `^\\d\\d:\\d\\d:\\d\\d ${userKey(account, user)} ${profilePattern} `,
    ),
  );
};

// parse `/run/dnsdist/doh`: dnsdist's per-minute DoH request buckets plus the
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

// count the new DoH requests since `previousBuckets` and update it to the
// new snapshot; live's per-window poll passes the same map each time.
// a bucket only grows while its minute is live, and a key dropped by the
// 24-hour rotation is forgotten. if the count drops while the key stays,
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
