#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: who-ecs.sh <ip>[/32]
# Shows the account, user, profile and Pi-hole groups owning a virtual ECS address (10.x.y.z).
set -e
IP=${1:?usage: who-ecs.sh <ip>[/32]}
IP=${IP%/32}
OCTET='0*(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
[[ "$IP" =~ ^10\.$OCTET\.$OCTET\.$OCTET$ ]] || { echo "not an ECS address: $IP" >&2; exit 1; }
U=/opt/nxd/dns/data/users.lua
ROWS=$(grep 'user=' "$U" | grep -F "ecs=\"$IP/" || true)
[ -n "$ROWS" ] || { echo "no profile owns $IP" >&2; exit 1; }
echo "$ROWS" | while read -r ROW; do
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  GRP=$(pihole-FTL sqlite3 -noheader -list -cmd ".timeout 10000" /etc/pihole/gravity.db \
    "select group_concat(g.name) from client c join client_by_group cg on cg.client_id=c.id join \"group\" g on g.id=cg.group_id where c.ip='$IP';")
  printf "%s %s %s %s\n" "$(get acct)" "$(get user)" "$(get profile)" "${GRP:-Default}"
done
