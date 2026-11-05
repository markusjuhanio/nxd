# Daily query counts written by dnsdist (dns/dnsdist/dnsdist.conf):
# /var/lib/nxd-stats/YYYY-MM-DD.stats, lines "<user>/<profile> <queries> <blocked>",
# plus "_all" for the whole service. Numbers only: no names, times or IPs.
STATS_DIR=/var/lib/nxd-stats
STATS_TODAY="$STATS_DIR/$(date +%F).stats"

# stats_sum <days>: "<key> <queries> <blocked>" summed over today and the days before
stats_sum() {
  local i f files=()
  for ((i = 0; i < $1; i++)); do
    f="$STATS_DIR/$(date -d "$i days ago" +%F).stats"
    [ -r "$f" ] && files+=("$f")
  done
  [ ${#files[@]} -gt 0 ] || return 0
  awk 'NF == 3 { q[$1] += $2; b[$1] += $3 } END { for (k in q) print k, q[k], b[k] }' "${files[@]}"
}

# stats_drop <user> [profile]: remove the rows from past days
# (dnsdist drops them from today's file by itself once users.lua no longer lists them)
stats_drop() {
  local f re="^$1/${2:-[a-z0-9]+} "
  for f in "$STATS_DIR"/*.stats; do
    [ -e "$f" ] && [ "$f" != "$STATS_TODAY" ] || continue
    grep -qE "$re" "$f" || continue
    grep -vE "$re" "$f" > "$f.tmp" || true
    cat "$f.tmp" > "$f"; rm -f "$f.tmp"
  done
}
