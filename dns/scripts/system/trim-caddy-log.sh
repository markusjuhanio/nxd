#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Keep at most 24h of DNS query data in logs.

# Caddy access log: drop lines older than 24h.
LOG=/var/log/caddy/access.log
CUT=$(( $(date +%s) - 86400 ))
if [ -s "$LOG" ]; then
  TMP=$(mktemp)
  awk -v cut="$CUT" '{ if (match($0, /"ts":[0-9.]+/)) { t=substr($0, RSTART+5, RLENGTH-5)+0; if (t >= cut) print } }' "$LOG" > "$TMP"
  cat "$TMP" > "$LOG"
  rm -f "$TMP"
fi

# Rotated Caddy logs: file time is the newest entry, so older than 24h means all of it.
find /var/log/caddy -name 'access-*.log.gz' -mmin +1440 -delete

# log2ram disk copy: query logs stay in RAM only (log2ram writes them back at shutdown).
rm -f /var/hdd.log/caddy/access* /var/hdd.log/pihole/pihole.log*

