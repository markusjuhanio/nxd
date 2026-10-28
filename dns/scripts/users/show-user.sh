#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-user.sh <user>
# Shows the account, limits and profiles of one user with their ECS address and Pi-hole group.
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: show-user.sh <user>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
ROWS=$(grep "user=\"$USR\"" "$U" || true)
[ -n "$ROWS" ] || { echo "user not found: $USR" >&2; exit 1; }
lim() { v=$(/usr/local/sbin/rate-limit.sh "$1" | cut -d" " -f2-); [ "$v" = "no limit" ] && echo none || echo "$v qps"; }
ACCT=$(echo "$ROWS" | grep -oP 'acct="\K[^"]+' | head -n1)
echo "account: $ACCT (shared limit: $(lim "@$ACCT"))"
echo "user limit (per profile): $(lim "$USR")"; echo
printf "%-12s %-16s %s\n" PROFILE ECS PIHOLE-GROUP
echo "$ROWS" | while read -r ROW; do
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  ECS=$(get ecs); IP=${ECS%/32}
  GRP=$(pihole-FTL sqlite3 -noheader -list -cmd ".timeout 10000" /etc/pihole/gravity.db \
    "select group_concat(g.name) from client c join client_by_group cg on cg.client_id=c.id join \"group\" g on g.id=cg.group_id where c.ip='$IP';")
  printf "%-12s %-16s %s\n" "$(get profile)" "$ECS" "${GRP:-Default}"
done

