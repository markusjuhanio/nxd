#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Writes the service totals (_all) for the public page every minute (cron):
# today and the last 7 days, numbers only. Kept in RAM (/run) and served by Caddy
# at /stats.json only while the public page is on.
set -e
. /opt/nxd/dns/scripts/lib/stats.inc
OUT=/run/nxd-public
LIVE=/srv/public-root/index.html
if [ ! -f "$LIVE" ]; then rm -f "$OUT/stats.json"; exit 0; fi
mkdir -p "$OUT"; chmod 755 "$OUT"
DAYS=""
for i in 6 5 4 3 2 1 0; do
  d=$(date -d "$i days ago" +%F)
  q=0; b=0
  read -r q b < <(awk '$1 == "_all" { print $2, $3 }' "$STATS_DIR/$d.stats" 2>/dev/null) || true
  DAYS+="${DAYS:+,}{\"d\":\"$d\",\"q\":${q:-0},\"b\":${b:-0}}"
done
TMP=$(mktemp "$OUT/.stats.XXXXXX")
printf '{"updated":"%s","days":[%s]}\n' "$(date +%H:%M)" "$DAYS" > "$TMP"
chmod 644 "$TMP"
mv "$TMP" "$OUT/stats.json"
