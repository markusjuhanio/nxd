// core/dnsdist/ratelimit.ts — read side of the dnsdist refusal counters in
// /run/dnsdist/ratelimit.stats. The file has "key=value" lines; the key is
// "ip" or the "account/user/profile" stats key. Account-limit refusals bump
// the profile key too.
import type { ServerContext } from '../runtime/context.ts';

import { parseLeadingNumber, sortByNumberDescending } from '../pure/format.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface RateLimitEntry {
  key: string; // The raw second field of the sorted "value key" line.
  value: string; // The raw first field, not numeric-normalized.
}

export interface RateLimitStats {
  entries: RateLimitEntry[];
  ip: number; // Sum of the values keyed 'ip'.
  user: number; // Sum of the values keyed anything else.
}

// Parse the "key=value" lines shared by this reader and live's LIMIT poll.
// The key ends at the first '=' and the value at the second '='; a line
// without '=' gets an empty value. A trailing newline does not create an
// empty record, but empty lines in the middle do produce ''/'' rows.
export const parseRateLimitEntries = (text: string): RateLimitEntry[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines.map((line) => {
    const firstEqualsIndex = line.indexOf('=');
    const key = firstEqualsIndex < 0 ? line : line.slice(0, firstEqualsIndex);
    let value = '';
    if (firstEqualsIndex >= 0) {
      const remainder = line.slice(firstEqualsIndex + 1);
      const secondEqualsIndex = remainder.indexOf('=');
      value =
        secondEqualsIndex < 0
          ? remainder
          : remainder.slice(0, secondEqualsIndex);
    }
    return { key, value };
  });
};

// An unreadable file returns all zeros and no rows.
export const readRateLimit = (context: ServerContext): RateLimitStats => {
  const result: RateLimitStats = { entries: [], ip: 0, user: 0 };
  if (!isReadableFile(context.ratelimitStats)) {
    return result;
  }
  const text = readIfExists(context.ratelimitStats);
  if (text === null) {
    return result;
  }

  const sortableRows: { line: string; num: number }[] = [];
  for (const { key, value } of parseRateLimitEntries(text)) {
    // The sums use the parsed key and value directly.
    if (key === 'ip') {
      result.ip += parseLeadingNumber(value);
    } else {
      result.user += parseLeadingNumber(value);
    }
    sortableRows.push({
      line: `${value} ${key}`,
      num: parseLeadingNumber(`${value} ${key}`),
    });
  }

  // Sort the "value key" lines by number, descending.
  sortByNumberDescending(sortableRows);

  result.entries = sortableRows.map((sortableRow) => {
    const fields: (string | undefined)[] = sortableRow.line.trim().split(/\s+/);
    return { key: fields[1] ?? '', value: fields[0] ?? '' };
  });
  return result;
};
