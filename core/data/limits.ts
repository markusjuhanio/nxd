// core/data/limits.ts — limits.lua parsing, the read side of rate-limit.sh.
// The file is written by rate-limit.sh:42-48 as `key = N,` for user ids and
// `_ip`, and `["@account"] = N,` for account limits; the read patterns are
// rate-limit.sh:19-21.

// 94dd585:dns/scripts/users/rate-limit.sh:19-21 — two sed -n expressions:
//   s/^ *\([a-z0-9_]*\) *= *\([0-9]*\),.*/\1 \2/p
//   s/^ *\["\(@[a-z0-9]*\)"\] *= *\([0-9]*\),.*/\1 \2/p
// Spaces only (sed ` *`), value must be digits immediately followed by a
// comma; anything else on the line is ignored.
export const parseLimitsLua = (text: string): Map<string, string> => {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    let m = /^ *([a-z0-9_]*) *= *([0-9]*),/.exec(line);
    if (m) {
      map.set(m[1], m[2]);
      continue;
    }
    m = /^ *\["(@[a-z0-9]*)"\] *= *([0-9]*),/.exec(line);
    if (m) {
      map.set(m[1], m[2]);
    }
  }
  return map;
};

// `${L[$k]:-no limit}` (rate-limit.sh:28): absent or empty value = no limit.
export const limitValue = (
  limits: ReadonlyMap<string, string>,
  key: string,
): string | undefined => {
  const v = limits.get(key);
  return v === undefined || v === '' ? undefined : v;
};
