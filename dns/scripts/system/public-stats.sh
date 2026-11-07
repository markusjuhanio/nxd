#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Writes the service totals (_all) for the public page every minute (cron):
# today, 7 days, 30 days and all time, plus the first day with stats. Numbers only.
# Kept in RAM (/run) and served by Caddy at /stats.json only while the public page is on.
set -e
. /opt/nxd/dns/scripts/lib/stats.inc
OUT=/run/nxd-public
LIVE=/srv/public-root/index.html
if [ ! -f "$LIVE" ]; then rm -f "$OUT/stats.json"; exit 0; fi
mkdir -p "$OUT"; chmod 755 "$OUT"
FIRST=$(ls "$STATS_DIR" 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.stats$' | sort | head -n1)
FIRST=${FIRST%.stats}; FIRST=${FIRST:-$(date +%F)}
P=""
for n in 1 7 30; do
  q=0; b=0
  read -r q b < <(stats_sum "$n" | awk '$1 == "_all" { print $2, $3 }') || true
  P+="${P:+,}{\"q\":${q:-0},\"b\":${b:-0}}"
done
# all time: every daily file (trim-stats keeps the _all rows)
read -r q b < <(cat "$STATS_DIR"/????-??-??.stats 2>/dev/null | awk '$1 == "_all" { q += $2; b += $3 } END { print q + 0, b + 0 }')
P+=",{\"q\":${q:-0},\"b\":${b:-0}}"
TMP=$(mktemp "$OUT/.stats.XXXXXX")
printf '{"updated":"%s","from":"%s","p":[%s]}\n' "$(date +%H:%M)" "$FIRST" "$P" > "$TMP"
chmod 644 "$TMP"
mv "$TMP" "$OUT/stats.json"
