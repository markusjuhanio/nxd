#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: usage.sh [hours]   (default: since last reset, max 24h)
# Queries and block percentage per account, profile and other clients.
U=/opt/nxd/dns/data/users.lua
H=${1:-}
[ -z "$H" ] || [[ "$H" =~ ^[0-9]+$ ]] || { echo "hours must be a number" >&2; exit 1; }
NOW=$(date +%s)
if [ -z "$H" ]; then
  . /usr/local/sbin/check-since.inc
  FROM=$SINCE; WL="24h"
  [ "$SINCE" -gt $((NOW-86400)) ] && WL="since $(date -d @"$SINCE" +%H:%M)"
else
  FROM=$((NOW-H*3600)); WL="last ${H}h"
fi
declare -A NAME ACC TOT BLK AQ AB
while read -r ROW; do
  ecs=$(echo "$ROW" | grep -oP 'ecs="\K[^"/]+')
  NAME[$ecs]="$(echo "$ROW" | grep -oP 'user="\K[^"]+')/$(echo "$ROW" | grep -oP 'profile="\K[^"]+')"
  ACC[$ecs]=$(echo "$ROW" | grep -oP 'acct="\K[^"]+' || true)
done < <(grep 'user=' "$U")
while read -r c n b; do
  TOT[$c]=$n; BLK[$c]=${b:-0}
done < <(pihole-FTL sqlite3 -noheader -list -separator ' ' -cmd ".timeout 10000" /etc/pihole/pihole-FTL.db \
  "select client, count(*), sum(status in (1,4,5,6,7,8,9,10,11,15,16)) from queries where timestamp > $FROM group by client;")
pct() { if [ "${TOT[$1]:-0}" -gt 0 ]; then echo "$(( ${BLK[$1]} * 100 / ${TOT[$1]} ))%"; else echo "-"; fi; }
fmt() { sed -e :a -e 's/\(.*[0-9]\)\([0-9]\{3\}\)/\1,\2/;ta'; }
row() { printf "  %7s · %5s · %s\n" "$(echo "$1" | fmt)" "$3" "$2"; }
echo "USAGE · $WL"
echo
echo "USERS"
row queries "account / profile" block
for e in "${!NAME[@]}"; do
  a=${ACC[$e]:-unknown}
  AQ[$a]=$(( ${AQ[$a]:-0} + ${TOT[$e]:-0} ))
  AB[$a]=$(( ${AB[$a]:-0} + ${BLK[$e]:-0} ))
done
for a in "${!AQ[@]}"; do
  p="-"
  [ "${AQ[$a]}" -gt 0 ] && p="$(( ${AB[$a]} * 100 / ${AQ[$a]} ))%"
  echo "${AQ[$a]}|$a|$p"
done | sort -t'|' -k1,1nr | while IFS='|' read -r n a p; do
  row "$n" "$a" "$p"
  for e in "${!NAME[@]}"; do
    [ "${ACC[$e]:-unknown}" = "$a" ] && echo "${TOT[$e]:-0}|${NAME[$e]}|$(pct "$e")"
  done | sort -t'|' -k1,1nr | while IFS='|' read -r n2 l p2; do
    row "$n2" "  $l" "$p2"
  done
done
echo
echo "OTHER"
row queries client block
RM_C=0; RM_Q=0; LINES=""
for c in "${!TOT[@]}"; do
  [ -n "${NAME[$c]:-}" ] && continue
  if [[ "$c" == 10.200.* ]]; then RM_C=$((RM_C+1)); RM_Q=$((RM_Q+TOT[$c])); continue; fi
  l=$c
  if [ "$c" = 127.0.0.1 ]; then
    l="mini (server)"
  elif [[ "$c" == 10.233.34.* ]]; then
    l="VPN $c"
  else
    h=$(timeout 2 getent hosts "$c" | awk '{print $2}' | cut -d. -f1)
    [ -n "$h" ] && l="${h:0:12} (.${c##*.})"
  fi
  LINES+="${TOT[$c]}|$l|$(pct "$c")"$'\n'
done
printf '%s' "$LINES" | sort -t'|' -k1,1nr | while IFS='|' read -r n l p; do
  row "$n" "$l" "$p"
done
if [ "$RM_C" -gt 0 ]; then
  printf "  %7s · %5s · %s\n" "$(echo "$RM_Q" | fmt)" "-" "deleted $([ "$RM_C" = 1 ] && echo profile || echo profiles) ($RM_C)"
fi

. /opt/nxd/dns/scripts/lib/ratelimit.inc
echo
if [ $((RLIP+RLUSR)) -eq 0 ]; then echo "LIMITS · none"; else echo "LIMITS · $((RLIP+RLUSR)) refused"; rl_rows; fi
