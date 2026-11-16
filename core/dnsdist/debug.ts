// core/dnsdist/debug.ts — debug.lua parsing (the read side of debug-user.sh).
// debug-user.sh:26-34 rewrites the file as `return {` + `  ["user"] = epoch,`
// lines + `}`; debug-log.sh:10 greps one user's expiry out of it.

// 723c29b:dns/scripts/check/debug-user.sh:28 — the writer's own charset is
// [a-z0-9_]+; leading whitespace allowed like the grep '^\s*' pattern.
export const parseDebugLua = (text: string): Map<string, number> => {
  const map = new Map<string, number>();
  for (const line of text.split('\n')) {
    const m = /^\s*\["([a-z0-9_]+)"\] = ([0-9]+)/.exec(line);
    if (m) {
      map.set(m[1], Number(m[2]));
    }
  }
  return map;
};

// debug-user.sh:28-31 — the keep-filter's row iteration: grep -oP
// '^\s*\["\K[a-z0-9_]+"\] = [0-9]+' then IFS='"' read + non-digit strip
// yields [user, epochText] pairs in file order (duplicates preserved, like
// the bash while-loop). The epoch stays the raw digit string — bash keeps
// it a string, compares it with [ ] decimal and prints it back verbatim
// (leading zeros survive a rewrite). Same line grammar as parseDebugLua.
export const debugEntries = (text: string): [string, string][] => {
  const out: [string, string][] = [];
  for (const line of text.split('\n')) {
    const m = /^\s*\["([a-z0-9_]+)"\] = ([0-9]+)/.exec(line);
    if (m) {
      out.push([m[1], m[2]]);
    }
  }
  return out;
};

// debug-user.sh:33-35 — the writer: `return {` + `  ["user"] = epoch,`
// lines + `}`; epochs print verbatim like bash's $e.
export const renderDebugLua = (
  entries: readonly (readonly [string, string])[],
): string => {
  const lines = ['return {'];
  for (const [u, e] of entries) {
    lines.push(`  ["${u}"] = ${e},`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
};
