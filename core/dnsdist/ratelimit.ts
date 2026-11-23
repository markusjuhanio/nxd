// core/dnsdist/ratelimit.ts — read side of ratelimit.inc: dnsdist's refusal
// counters in /run/dnsdist/ratelimit.stats ("key=value" lines; key is a user
// id, "_ip" or "@account").
import type { ServerContext } from '../runtime/context.ts';

import { awkNum, sortNumDesc } from '../pure/format.ts';
import { isReadableFile, readIfExists } from '../runtime/fsx.ts';

export interface RatelimitEntry {
  key: string; // the raw second field of the sorted "value key" line
  value: string; // the raw first field (not numeric-normalized, like awk %s)
}

export interface RatelimitStats {
  entries: RatelimitEntry[];
  ip: number; // RLIP — awk -F= '$1=="ip"{s+=$2}' (ratelimit.inc:5)
  user: number; // RLUSR — awk -F= '$1!="ip"{s+=$2}' (ratelimit.inc:6)
}

// ratelimit.inc:4-12 — the shared key=value parser both readers
// (readRatelimit, live's LIMIT poll) use. awk -F= '{print $2" "$1}'
// fields: the key is up to the first '=', the value up to the second;
// lines without '=' give an empty value. awk reads records, not split
// artifacts: a trailing newline does not create an empty record (middle
// empty lines DO produce ''/'' rows, like awk on an empty line).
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

// ratelimit.inc:4-12. Unreadable file → all zeros and no rows, like the
// bash [ -r "$RLF" ] guard.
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
    // the sum awks read the same $1/$2 fields directly
    if (key === 'ip') {
      out.ip += awkNum(value);
    } else {
      out.user += awkNum(value);
    }
    rows.push({ line: `${value} ${key}`, num: awkNum(`${value} ${key}`) });
  }
  // sort -rn on the "value key" lines (ratelimit.inc:7,11)
  sortNumDesc(rows);
  out.entries = rows.map((r) => {
    const f: (string | undefined)[] = r.line.trim().split(/\s+/);
    return { key: f[1] ?? '', value: f[0] ?? '' };
  });
  return out;
};
