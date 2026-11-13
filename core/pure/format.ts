// Output formatting helpers ported from the duplicated bash definitions
// (ts-core plan → core/pure). Pure: no node: imports.
// Every function cites the bash line it ports; expected outputs are pinned
// by tests/core/pure/format.test.ts.

// cd70b04:dns/scripts/check/check-details.sh:15 / ca95f10:dns/scripts/users/usage.sh:27 — sed thousands separators:
//   sed -e :a -e 's/\(.*[0-9]\)\([0-9]\{3\}\)/\1,\2/;ta'
// Greedy leftmost match, repeated until no digit-ending prefix has 3 digits
// after it — ported literally so multi-run strings behave identically.
export function fmt(value: number | string): string {
  let out = String(value);
  for (;;) {
    const m = /^(.*[0-9])([0-9]{3})/.exec(out);
    if (!m) {
      return out;
    }
    out = m[1] + ',' + m[2] + out.slice(m[0].length);
  }
}

// cd70b04:dns/scripts/check/check-details.sh:16 — awk: n>=1000 → "%.1fk" of n/1000, else "%d".
// awk prints 0 for non-numeric input; mirrored for safety.
export function kfmt(n: number): string {
  if (!Number.isFinite(n)) {
    return '0';
  }
  if (n >= 1000) {
    return (n / 1000).toFixed(1) + 'k';
  }
  return String(Math.trunc(n));
}

// cd70b04:dns/scripts/check/check-all.sh:2 / cd70b04:dns/scripts/check/check-details.sh:2 — [ "$1" = 1 ] && "$2" || "$3".
export function pl(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

// cd70b04:dns/scripts/check/check-details.sh:18-21 — compact age: <120 s, <2 h minutes, <2 d hours, else days.
// Bash $((s/N)) truncates toward zero; Math.trunc matches.
export function ago(seconds: number): string {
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
}

// printf "%Ns" / "%-Ns" field widths used by the row helpers
// (cd70b04:dns/scripts/check/check-all.sh:123 ff. "%-10s",
//  cd70b04:dns/scripts/check/check-details.sh:42 "%6s",
//  ca95f10:dns/scripts/users/usage.sh:28 "%7s %5s").
// printf pads to a minimum width and never truncates — padStart/padEnd match.
export function padLeft(value: string | number, width: number): string {
  return String(value).padStart(width, ' ');
}

export function padRight(value: string | number, width: number): string {
  return String(value).padEnd(width, ' ');
}
