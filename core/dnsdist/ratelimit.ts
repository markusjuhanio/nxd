// core/dnsdist/ratelimit.ts — read side of ratelimit.inc: dnsdist's refusal
// counters in /run/dnsdist/ratelimit.stats ("key=value" lines; key is a user
// id, "_ip" or "@account").
import type { ServerContext } from '../runtime/context.ts';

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
  // awk reads records, not split artifacts: a trailing newline does not
  // create an empty record (middle empty lines DO produce ' ' rows, like
  // awk '{print $2" "$1}' on an empty line).
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  for (const line of lines) {
    // awk -F= '{print $2" "$1}': $1 is up to the first '=', $2 up to the
    // second; lines without '=' give an empty $2. The sum awks read the
    // same $1/$2 fields directly.
    const i = line.indexOf('=');
    const key = i < 0 ? line : line.slice(0, i);
    let value = '';
    if (i >= 0) {
      const rest = line.slice(i + 1);
      const j = rest.indexOf('=');
      value = j < 0 ? rest : rest.slice(0, j);
    }
    if (key === 'ip') {
      out.ip += awkNum(value);
    } else {
      out.user += awkNum(value);
    }
    rows.push({ line: `${value} ${key}`, num: awkNum(`${value} ${key}`) });
  }
  // sort -rn on the "value key" lines: numeric desc on the leading value;
  // ties fall to the last-resort whole-line compare which honors -r, i.e.
  // byte-DESCENDING (ratelimit.inc:7,11).
  rows.sort(
    (a, b) => b.num - a.num || (a.line < b.line ? 1 : a.line > b.line ? -1 : 0),
  );
  out.entries = rows.map((r) => {
    const f: (string | undefined)[] = r.line.trim().split(/\s+/);
    return { key: f[1] ?? '', value: f[0] ?? '' };
  });
  return out;
};

// awk numeric coercion: leading numeric prefix of the field, else 0.
const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};
