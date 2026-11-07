#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Daily stats retention: per-profile rows 90 days; the service total (_all) is kept
# (one anonymous line per day, used for "all time" on the public page).
set -e
. /opt/nxd/dns/scripts/lib/stats.inc
KEEP_ROWS=$(date -d '90 days ago' +%F)
for f in "$STATS_DIR"/????-??-??.stats; do
  [ -e "$f" ] || continue
  d=$(basename "$f" .stats)
  if [[ "$d" < "$KEEP_ROWS" ]] && grep -qv '^_all ' "$f"; then
    grep '^_all ' "$f" > "$f.tmp" || true
    cat "$f.tmp" > "$f"; rm -f "$f.tmp"
  fi
done
