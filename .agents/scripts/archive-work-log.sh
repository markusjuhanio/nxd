#!/bin/bash
# Moves finished entries from docs/work-log.md to docs/work-log-archive/YYYY-MM.md.
# An entry is finished when it has no open TODO ("- [ ]" at any indent); the newest
# entry always stays. Archive files keep entries unchanged, newest first.
# Usage: .agents/scripts/archive-work-log.sh [--apply] [-h|--help]   (without --apply: dry run)
#        Without --apply: dry run, ends with a count line.
# Portable: bash 3.2 and BSD awk (macOS) as well as GNU tools.
set -euo pipefail
cd "$(dirname "$0")/../.."
LOG=docs/work-log.md
ARCH=docs/work-log-archive
APPLY=0
if [ $# -gt 1 ]; then
  echo "Error: too many arguments" >&2
  echo "Usage: .agents/scripts/archive-work-log.sh [--apply] [-h|--help]" >&2
  exit 1
fi
case "${1:-}" in
  "") ;;                              # no argument
  --apply) ;;                         # apply mode
  -h|--help) echo "Usage: .agents/scripts/archive-work-log.sh [--apply] [-h|--help]"; exit 0 ;;
  *) echo "Error: invalid argument '$1'" >&2; echo "Usage: .agents/scripts/archive-work-log.sh [--apply] [-h|--help]" >&2; exit 1 ;;
esac
[ "${1:-}" = --apply ] && APPLY=1
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# split <file> <dir>: writes pre.md (text before the first entry) and e<n>.md per entry
split_log() {
  mkdir -p "$2"
  awk -v d="$2" '
    /^## \[[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]\]/ { n++; f = sprintf("%s/e%04d.md", d, n) }
    { if (n == 0) print > (d "/pre.md"); else print > f }
  ' "$1"
}
stamp() { head -n 1 "$1" | cut -c5-20; }   # "YYYY-MM-DD HH:MM"
# trim trailing blank lines of an entry and end it with one blank line
tidy() { awk '{ l[NR] = $0 } END { n = NR; while (n > 0 && l[n] == "") n--; for (i = 1; i <= n; i++) print l[i]; print "" }' "$1"; }

split_log "$LOG" "$TMP/log"
: > "$TMP/keep"; : > "$TMP/move"
first=1
for e in "$TMP"/log/e*.md; do
  [ -e "$e" ] || continue
  if [ $first = 1 ] || grep -qE '^[[:space:]]*- \[ \]' "$e"; then echo "$e" >> "$TMP/keep"; else echo "$e" >> "$TMP/move"; fi
  first=0
done
if [ ! -s "$TMP/move" ]; then echo "nothing to archive"; echo "work-log.md: $(wc -l < "$TMP/keep" | tr -d ' ') entries kept, 0 would be archived"; exit 0; fi

while read -r e; do
  s=$(stamp "$e")
  echo "$([ $APPLY = 1 ] && echo moved || echo 'would move'): $(head -n 1 "$e" | cut -c4-) -> $ARCH/${s:0:7}.md"
done < "$TMP/move"
if [ $APPLY = 0 ]; then echo "dry run; add --apply to move"; echo "work-log.md: $(wc -l < "$TMP/keep" | tr -d ' ') entries kept, $(wc -l < "$TMP/move" | tr -d ' ') would be archived"; exit 0; fi

mkdir -p "$ARCH"
for month in $(while read -r e; do s=$(stamp "$e"); echo "${s:0:7}"; done < "$TMP/move" | sort -u); do
  out="$ARCH/$month.md"; dir="$TMP/arch-$month"
  if [ -f "$out" ]; then split_log "$out" "$dir"; else mkdir -p "$dir"; fi
  # list "stamp<TAB>file" for old and moved entries of this month, skip moved headers already archived
  : > "$TMP/list"
  for e in "$dir"/e*.md; do [ -e "$e" ] && printf '%s\t%s\n' "$(stamp "$e")" "$e" >> "$TMP/list"; done
  while read -r e; do
    s=$(stamp "$e"); [ "${s:0:7}" = "$month" ] || continue
    h=$(head -n 1 "$e")
    found=0
    for o in "$dir"/e*.md; do [ -e "$o" ] && [ "$(head -n 1 "$o")" = "$h" ] && found=1; done
    [ $found = 1 ] || printf '%s\t%s\n' "$s" "$e" >> "$TMP/list"
  done < "$TMP/move"
  {
    printf '# Work log archive %s\n\nFinished entries moved from docs/work-log.md, newest first.\n\n' "$month"
    sort -r "$TMP/list" | cut -f2 | while read -r e; do tidy "$e"; done
  } > "$TMP/out.md"
  awk '{ l[NR] = $0 } END { n = NR; while (n > 0 && l[n] == "") n--; for (i = 1; i <= n; i++) print l[i] }' "$TMP/out.md" > "$out"
done

{
  [ -f "$TMP/log/pre.md" ] && cat "$TMP/log/pre.md"
  while read -r e; do tidy "$e"; done < "$TMP/keep"
} > "$TMP/log.md"
awk '{ l[NR] = $0 } END { n = NR; while (n > 0 && l[n] == "") n--; for (i = 1; i <= n; i++) print l[i] }' "$TMP/log.md" > "$LOG"
echo "work-log.md: $(wc -l < "$TMP/keep" | tr -d ' ') entries kept, $(wc -l < "$TMP/move" | tr -d ' ') archived"
