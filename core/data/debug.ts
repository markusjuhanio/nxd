// core/data/debug.ts — debug.lua parsing (the read side of debug-user.sh).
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
