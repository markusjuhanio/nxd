import type { ServerContext } from '../runtime/context.ts';

import {
  compareStrings,
  parseLeadingNumber,
  splitOutputLines,
} from '../pure/format.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface RateLimitEntry {
  key: string; // the raw second field of the sorted "value key" line.
  value: string; // the raw first field, not numeric-normalized.
}

export interface RateLimitStats {
  entries: RateLimitEntry[];
  ip: number; // sum of the values keyed 'ip'.
  user: number; // sum of the values keyed anything else.
}

// parse the "key=value" lines shared by this reader and live's LIMIT poll.
// the key ends at the first '=' and the value at the second '='; a line
// without '=' gets an empty value. a trailing newline does not create an
// empty record, but empty lines in the middle do produce ''/'' rows.
export const parseRateLimitEntries = (text: string): RateLimitEntry[] => {
  const lines = splitOutputLines(text);
  return lines.map((line) => {
    const firstEqualsIndex = line.indexOf('=');
    const key = firstEqualsIndex < 0 ? line : line.slice(0, firstEqualsIndex);
    const remainder =
      firstEqualsIndex < 0 ? '' : line.slice(firstEqualsIndex + 1);
    const secondEqualsIndex = remainder.indexOf('=');
    const value =
      secondEqualsIndex < 0 ? remainder : remainder.slice(0, secondEqualsIndex);
    return { key, value };
  });
};

// an unreadable file returns all zeros and no rows.
export const readRateLimit = (context: ServerContext): RateLimitStats => {
  const result: RateLimitStats = { entries: [], ip: 0, user: 0 };
  if (!isReadableFile(context.ratelimitStats)) {
    return result;
  }
  const text = readIfExists(context.ratelimitStats);
  if (text === null) {
    return result;
  }

  const sortableRows: {
    entry: RateLimitEntry;
    num: number;
    sortKey: string;
  }[] = [];
  for (const { key, value } of parseRateLimitEntries(text)) {
    // the sums use the parsed key and value directly.
    if (key === 'ip') {
      result.ip += parseLeadingNumber(value);
    } else {
      result.user += parseLeadingNumber(value);
    }

    const trimmedKey = key.trim();
    const trimmedValue = value.trim();
    const entry: RateLimitEntry =
      trimmedValue === ''
        ? { key: '', value: trimmedKey }
        : { key: trimmedKey, value: trimmedValue };
    sortableRows.push({
      entry,
      num: parseLeadingNumber(entry.value),
      sortKey: `${value} ${key}`,
    });
  }

  sortableRows.sort(
    (left, right) =>
      right.num - left.num || compareStrings(right.sortKey, left.sortKey),
  );
  result.entries = sortableRows.map((sortableRow) => sortableRow.entry);
  return result;
};
