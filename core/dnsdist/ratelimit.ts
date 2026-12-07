// core/dnsdist/ratelimit.ts — read side of ratelimit: dnsdist's refusal
// counters in /run/dnsdist/ratelimit.stats ("key=value" lines; key is
// "ip" or the "acct/user/profile" stats key — account-limit refusals
// bump the profile key too).
import type { ServerContext } from '../runtime/context.ts';

import { parseLeadingNumber, sortByNumberDescending } from '../pure/format.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface RatelimitEntry {
  key: string; // the raw second field of the sorted "value key" line
  value: string; // the raw first field (not numeric-normalized)
}

export interface RatelimitStats {
  entries: RatelimitEntry[];
  ip: number; // sum of the values keyed 'ip'
  user: number; // sum of the values keyed anything else
}

// the shared key=value parser both readers (readRatelimit, live's
// LIMIT poll) use. The key is up to the first '=', the value up to the
// second; lines without '=' give an empty value. A trailing newline
// does not create an empty record, but empty lines in the middle DO
// produce ''/'' rows.
export const parseRatelimitEntries = (text: string): RatelimitEntry[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines.map((line) => {
    const i = line.indexOf('=');
    const key = i < 0 ? line : line.slice(0, i);
    let value = '';
    if (i >= 0) {
      const rest = line.slice(i + 1);
      const j = rest.indexOf('=');
      value = j < 0 ? rest : rest.slice(0, j);
    }
    return { key, value };
  });
};

// Unreadable file → all zeros and no rows.
export const readRatelimit = (ctx: ServerContext): RatelimitStats => {
  const out: RatelimitStats = { entries: [], ip: 0, user: 0 };
  if (!isReadableFile(ctx.ratelimitStats)) {
    return out;
  }
  const text = readIfExists(ctx.ratelimitStats);
  if (text === null) {
    return out;
  }

  const rows: { line: string; num: number }[] = [];
  for (const { key, value } of parseRatelimitEntries(text)) {
    // the sums use the parsed key/value directly
    if (key === 'ip') {
      out.ip += parseLeadingNumber(value);
    } else {
      out.user += parseLeadingNumber(value);
    }
    rows.push({
      line: `${value} ${key}`,
      num: parseLeadingNumber(`${value} ${key}`),
    });
  }

  // numeric descending sort on the "value key" lines
  sortByNumberDescending(rows);

  out.entries = rows.map((r) => {
    const f: (string | undefined)[] = r.line.trim().split(/\s+/);
    return { key: f[1] ?? '', value: f[0] ?? '' };
  });
  return out;
};
