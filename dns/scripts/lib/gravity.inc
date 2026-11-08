# Last blocklist update (gravity) from gravity.db: age in hours and domain count.
# Sets LISTS (text) and GRVLATE (1 when older than 12 h or unknown). Gravity runs 4x a day.
GRV=$(pihole-FTL sqlite3 -list /etc/pihole/gravity.db "select (select value from info where property='updated'), (select value from info where property='gravity_count');" 2>/dev/null)
GRVT=${GRV%%|*}; GRVN=${GRV##*|}; GRVLATE=0
if [[ "$GRVT" =~ ^[0-9]+$ ]]; then
  GRVH=$(( ($(date +%s) - GRVT) / 3600 ))
  LISTS="${GRVH}h ago · $(awk -v n="${GRVN:-0}" 'BEGIN{ printf "%.1fM", n/1000000 }') domains"
  [ "$GRVH" -gt 12 ] && { LISTS="$LISTS · LATE"; GRVLATE=1; }
else
  LISTS="unknown"; GRVLATE=1
fi
