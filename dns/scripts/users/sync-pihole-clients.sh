#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Sets the Pi-hole client comment (user/profile) for every user in users.lua.
# Keeps the existing group; profiles without a client row get Default.
U=/opt/nxd/dns/data/users.lua
P=/opt/nxd/dns/scripts/lib/pihole-client.sh
grep 'user=' "$U" | while read -r ROW; do
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  IP=$(get ecs | cut -d/ -f1)
  USR=$(get user); NM=$(get profile)
  GRP=$(pihole-FTL sqlite3 -noheader -list -cmd ".timeout 10000" /etc/pihole/gravity.db \
    "select g.name from client c join client_by_group cg on cg.client_id=c.id join \"group\" g on g.id=cg.group_id where c.ip='$IP' limit 1;")
  $P add "$IP" "${GRP:-Default}" "$USR/$NM" && echo "named $USR/$NM ($IP)"
done
