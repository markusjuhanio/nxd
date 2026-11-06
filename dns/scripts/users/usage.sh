#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: usage.sh [days]   (default 1 = today)
# Queries and block percentage per account and profile, from the daily counts written by dnsdist.
U=/opt/nxd/dns/data/users.lua
. /opt/nxd/dns/scripts/lib/stats.inc
DAYS=${1:-1}
[[ "$DAYS" =~ ^[0-9]+$ ]] && [ "$DAYS" -ge 1 ] || { echo "days must be a number, at least 1" >&2; exit 1; }
if [ "$DAYS" -eq 1 ]; then WL="today"; else WL="last $DAYS days"; fi
# say when the stats start later than the asked period (stats exist since the first day dnsdist wrote them)
FIRST=""
for ((i = DAYS - 1; i >= 0; i--)); do
  [ -r "$STATS_DIR/$(date -d "$i days ago" +%F).stats" ] && { FIRST=$(date -d "$i days ago" +%F); break; }
done
if [ -z "$FIRST" ]; then WL="$WL (no data)"
elif [ "$FIRST" != "$(date -d "$((DAYS - 1)) days ago" +%F)" ]; then WL="$WL (data from $FIRST)"; fi
declare -A ACC OFF TOT BLK AQ AB
while read -r ROW; do
  k="$(echo "$ROW" | grep -oP 'user="\K[^"]+')/$(echo "$ROW" | grep -oP 'profile="\K[^"]+')"
  ACC[$k]=$(echo "$ROW" | grep -oP 'acct="\K[^"]+' || true)
  [[ "$ROW" == *"stats=false"* ]] && OFF[$k]=1
done < <(grep 'user=' "$U")
while read -r k n b; do
  TOT[$k]=$n; BLK[$k]=$b
done < <(stats_sum "$DAYS")
pct() { if [ "${2:-0}" -gt 0 ]; then echo "$(( ${1:-0} * 100 / $2 ))%"; else echo "-"; fi; }
fmt() { sed -e :a -e 's/\(.*[0-9]\)\([0-9]\{3\}\)/\1,\2/;ta'; }
row() { printf "  %7s · %5s · %s\n" "$(echo "$1" | fmt)" "$3" "$2"; }
echo "USAGE · $WL"
echo
echo "USERS"
row queries "account / profile" block
for k in "${!ACC[@]}"; do
  a=${ACC[$k]:-unknown}
  AQ[$a]=$(( ${AQ[$a]:-0} + ${TOT[$k]:-0} ))
  AB[$a]=$(( ${AB[$a]:-0} + ${BLK[$k]:-0} ))
done
for a in "${!AQ[@]}"; do
  echo "${AQ[$a]}|$a|$(pct "${AB[$a]}" "${AQ[$a]}")"
done | sort -t'|' -k1,1nr | while IFS='|' read -r n a p; do
  row "$n" "$a" "$p"
  for k in "${!ACC[@]}"; do
    [ "${ACC[$k]:-unknown}" = "$a" ] || continue
    if [ -n "${OFF[$k]:-}" ]; then echo "0|$k|off"; else echo "${TOT[$k]:-0}|$k|$(pct "${BLK[$k]:-0}" "${TOT[$k]:-0}")"; fi
  done | sort -t'|' -k1,1nr | while IFS='|' read -r n2 l p2; do
    if [ "$p2" = off ]; then printf "  %7s · %5s · %s\n" "-" "-" "  $l (stats off)"; else row "$n2" "  $l" "$p2"; fi
  done
done
echo
echo "TOTAL"
row "${TOT[_all]:-0}" "all profiles (incl. stats off, deleted)" "$(pct "${BLK[_all]:-0}" "${TOT[_all]:-0}")"

. /opt/nxd/dns/scripts/lib/ratelimit.inc
echo
if [ $((RLIP+RLUSR)) -eq 0 ]; then echo "LIMITS · none"; else echo "LIMITS · $((RLIP+RLUSR)) refused"; rl_rows; fi
