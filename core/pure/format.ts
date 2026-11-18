// Output formatting helpers ported from the duplicated bash definitions
// (ts-core migration → core/pure). Pure: no node: imports.
// Every function cites the bash line it ports; expected outputs are pinned
// by tests/core/pure/format.test.ts.

// cd70b04:dns/scripts/check/check-details.sh:15 / ca95f10:dns/scripts/users/usage.sh:27 — sed thousands separators:
//   sed -e :a -e 's/\(.*[0-9]\)\([0-9]\{3\}\)/\1,\2/;ta'
// One regex instead of the loop: insert a comma wherever a digit is
// followed by whole groups of three digits to the run's end. The (?<=\d)
// lookbehind keeps the sed "prefix ends in a digit" rule — a letter
// before the run (abc123) gets no comma — and multi-run strings behave
// identically to the loop.
export const fmt = (value: number | string): string => {
  return String(value).replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ',');
};

// cd70b04:dns/scripts/check/check-details.sh:16 — awk: n>=1000 → "%.1fk" of n/1000, else "%d".
// awk prints 0 for non-numeric input; mirrored for safety.
export const kfmt = (n: number): string => {
  if (!Number.isFinite(n)) {
    return '0';
  }
  if (n >= 1000) {
    return fmtF(n / 1000, 1) + 'k';
  }
  return String(Math.trunc(n));
};

// printf %.*f rounding (awk printf, C printf): round half to EVEN on exact
// .5 ties — glibc uses the IEEE roundTiesToEven mode, so %.0f of 12.5 is
// "12" but of 13.5 is "14". Math.round and toFixed break ties away from
// zero, which disagrees on exact-tie inputs (12.5, 1.25 …).
export const fmtF = (x: number, digits: number): string => {
  const scale = 10 ** digits;
  const scaled = Math.abs(x) * scale;
  const fl = Math.floor(scaled);
  const diff = scaled - fl;
  const r = diff > 0.5 ? fl + 1 : diff < 0.5 ? fl : fl % 2 === 0 ? fl : fl + 1;
  return `${x < 0 ? '-' : ''}${(r / scale).toFixed(digits)}`;
};

// cd70b04:dns/scripts/check/check-all.sh:2 / cd70b04:dns/scripts/check/check-details.sh:2 — [ "$1" = 1 ] && "$2" || "$3".
export const pl = (count: number, one: string, many: string): string => {
  return count === 1 ? one : many;
};

// The "no limit" rendering shared by the show-* commands
// (show-users.sh:5 lim(), show-user.sh, show-account.sh): ${L[$k]:-none}
// → 'none' or 'N qps'.
export const qpsText = (limit: string | undefined): string => {
  return limit === undefined ? 'none' : `${limit} qps`;
};

// cd70b04:dns/scripts/check/check-details.sh:18-21 — compact age: <120 s, <2 h minutes, <2 d hours, else days.
// Bash $((s/N)) truncates toward zero; Math.trunc matches.
export const ago = (seconds: number): string => {
  const s = Math.trunc(seconds);
  if (s < 120) {
    return `${s}s`;
  }
  if (s < 7200) {
    return `${Math.trunc(s / 60)}m`;
  }
  if (s < 172800) {
    return `${Math.trunc(s / 3600)}h`;
  }
  return `${Math.trunc(s / 86400)}d`;
};

// printf "%Ns" / "%-Ns" field widths used by the row helpers
// (cd70b04:dns/scripts/check/check-all.sh:123 ff. "%-10s",
//  cd70b04:dns/scripts/check/check-details.sh:42 "%6s",
//  ca95f10:dns/scripts/users/usage.sh:28 "%7s %5s").
// printf pads to a minimum width and never truncates — padStart/padEnd match.
export const padLeft = (value: string | number, width: number): string => {
  return String(value).padStart(width, ' ');
};

export const padRight = (value: string | number, width: number): string => {
  return String(value).padEnd(width, ' ');
};

// Local-time date formats ported from the date(1) invocations in the
// scripts. JS Date uses the same system TZ as date(1); %Y is padded to 4.
const pad2 = (n: number): string => {
  return String(n).padStart(2, '0');
};

// date '+%F' / strftime %Y-%m-%d
export const localYmd = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

// date '+%H:%M'
export const localHm = (ms: number): string => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// date '+%F %T' / '+%Y-%m-%d %H:%M:%S' (check-since.inc:8, reset-logs.sh:6)
export const localYmdHms = (ms: number): string => {
  const d = new Date(ms);
  return `${localYmd(ms)} ${localHm(ms)}:${pad2(d.getSeconds())}`;
};

// date -d "N days ago" +%F — GNU date computes now minus N*86400 s and
// formats the local date of that instant (stats.inc:11, usage.sh:13,16).
export const daysAgoYmd = (days: number, nowMs: number): string => {
  return localYmd(nowMs - days * 86400000);
};

// date -Is — ISO 8601 local time, seconds precision, numeric zone offset:
// 2026-11-14T15:04:05+03:00 (file-check.sh:40).
export const isoLocal = (ms: number): string => {
  const d = new Date(ms);
  const offMin = -d.getTimezoneOffset(); // minutes east of UTC
  const sign = offMin < 0 ? '-' : '+';
  const abs = Math.abs(offMin);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');
  return `${localYmd(ms)}T${localHm(ms)}:${pad2(d.getSeconds())}${sign}${oh}:${om}`;
};

// awk's OFMT/CONVFMT '%.6g' — 6 significant digits, %e style when the
// decimal exponent is < -4 or >= 6, else %f, trailing zeros stripped.
// Used where script output embeds awk-printed numbers verbatim
// (public-stats.sh:17,21,24 JSON values).
export const awkG6 = (n: number): string => {
  if (!Number.isFinite(n)) {
    return 'nan';
  }
  if (n === 0) {
    return '0';
  }
  // round to 6 significant digits first — rounding can bump the exponent
  // (999999.9 → 1e+06)
  const rounded = Number(n.toPrecision(6));
  const rexp = Math.floor(Math.log10(Math.abs(rounded)));
  if (rexp >= 6 || rexp < -4) {
    const [mant, ex] = rounded.toExponential(5).split('e');
    const m = mant.replace(/0+$/, '').replace(/\.$/, '');
    const sign = ex.startsWith('-') ? '-' : '+';
    const digits = ex.replace(/^[+-]/, '').padStart(2, '0');
    return `${m}e${sign}${digits}`;
  }
  const decimals = Math.max(0, 5 - rexp);
  let s = rounded.toFixed(decimals);
  if (s.includes('.')) {
    s = s.replace(/0+$/, '').replace(/\.$/, '');
  }
  return s;
};

// awk numeric coercion of a field: leading numeric prefix, else 0.
// Shared by the stats parsers (stats.inc:15, ratelimit.inc:5-6) and the
// check readers (workarounds report #1/#8).
export const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};

// sort -V approximation for the "10.X.Y.Z/32" ecs keys: maximal digit runs
// compare numerically, everything else byte-wise. Identical to -V for the
// canonical values add-profile.sh writes; only hand-corrupted rows could
// order differently (ts-core migration → S2 Limits).
export const compareVersion = (a: string, b: string): number => {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(j);
    const da = ca >= 48 && ca <= 57;
    const db = cb >= 48 && cb <= 57;
    if (da && db) {
      let ei = i;
      let ej = j;
      while (ei < a.length && isDigit(a.charCodeAt(ei))) {
        ei++;
      }
      while (ej < b.length && isDigit(b.charCodeAt(ej))) {
        ej++;
      }
      const na = a.slice(i, ei).replace(/^0+(?=\d)/, '');
      const nb = b.slice(j, ej).replace(/^0+(?=\d)/, '');
      if (na.length !== nb.length) {
        return na.length < nb.length ? -1 : 1;
      }
      if (na !== nb) {
        return na < nb ? -1 : 1;
      }
      i = ei;
      j = ej;
      continue;
    }
    if (ca !== cb) {
      return ca < cb ? -1 : 1;
    }
    i++;
    j++;
  }
  const ra = a.length - i;
  const rb = b.length - j;
  if (ra !== rb) {
    return ra < rb ? -1 : 1;
  }
  return 0;
};

const isDigit = (code: number): boolean => {
  return code >= 48 && code <= 57;
};

// Byte-order string compare — what the scripts' sort(1) calls do under the
// server's C locale for the [a-z0-9_/] id charset (S2 plan → Limits).
export const cmpStr = (a: string, b: string): number => {
  return a < b ? -1 : a > b ? 1 : 0;
};

// sort -rn on "num rest" lines: numeric desc on the leading number, ties
// fall to the last-resort whole-line compare which honors -r (desc).
export const sortNumDesc = (rows: { line: string; num: number }[]): void => {
  rows.sort(
    (a, b) => b.num - a.num || (a.line < b.line ? 1 : a.line > b.line ? -1 : 0),
  );
};

// `sort | uniq -c | sort -rn` (check-details.sh): count each value, then
// order count-desc with the same whole-line-desc tiebreak sortNumDesc gives.
export const countList = (values: string[]): { n: number; v: string }[] => {
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const rows = [...counts.entries()].map(([v, n]) => ({
    line: `${n} ${v}`,
    n,
    num: n,
    v,
  }));
  sortNumDesc(rows);
  return rows.map(({ n, v }) => ({ n, v }));
};

// bash `read -r a b c …` field splitting: IFS whitespace runs collapse,
// leading/trailing blanks are ignored, and the LAST variable receives the
// rest of the line (internal blanks kept). Used wherever a script pipes
// emitted "f1 f2 f3 f4" lines through read(1).
export const readFields = (line: string, vars: number): string[] => {
  const trimmed = line.trim();
  const parts = trimmed === '' ? [] : trimmed.split(/\s+/);
  const out: string[] = [];
  for (let i = 0; i < vars; i++) {
    if (i === vars - 1) {
      out.push(parts.slice(i).join(' '));
    } else {
      out.push(i < parts.length ? parts[i] : '');
    }
  }
  return out;
};

// add-profile.sh:84-90 — the seven output lines after a successful add.
// add-profile prints all of them; add-user prints only the first four
// (decision 2026-11-17: the DoH/DoT/download URLs stay hidden and
// `show links` points at show-profile, like `| head -n 4` did).
export const addedProfileLines = (p: {
  dlPath: string;
  dohPath: string;
  domain: string;
  dotResult: string;
  ecs: string;
  group: string;
  httpCode: number;
  profile: string;
  sniHost: string;
  user: string;
}): string[] => {
  return [
    `profile ${p.profile} added to user ${p.user} (ECS ${p.ecs})`,
    `Pi-hole group: ${p.group}`,
    `DoH test: HTTP ${p.httpCode} (expected 200)`,
    `DoT test: ${p.dotResult === '' ? 'FAIL' : p.dotResult}`,
    `DoH:     https://${p.domain}/${p.dohPath}`,
    `DoT:     ${p.sniHost}`,
    `profile: https://${p.domain}/${p.dlPath}/nxd_doh.mobileconfig`,
  ];
};

// update-profile.sh:82-83 — the two lines after a successful re-render,
// shared by update-profile, update-all-profiles and the two rotates that
// re-render inline.
export const updatedProfileLines = (
  prof: string,
  enddate: string,
): string[] => {
  return [`profile updated for ${prof}`, `certificate valid until: ${enddate}`];
};

// rate-limit.sh:61 — the user-limit line shared by `rate-limit <user> N`
// and add-user's post-create limit.
export const limitLine = (usr: string, qps: string): string => {
  return `limit for ${usr}: ${qps} qps per profile`;
};
