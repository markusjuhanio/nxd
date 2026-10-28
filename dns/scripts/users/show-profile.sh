#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-profile.sh <user> <profile>
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: show-profile.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: show-profile.sh <user> <profile>}
ROW=$(grep "user=\"$USR\", profile=\"$PROF\"" $U || true)
[ -n "$ROW" ] || { echo "profile not found: $USR/$PROF"; exit 1; }
get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
echo "name:      $USR/$PROF"
echo "DoH URL:   https://$DOMAIN$(get path)"
echo "DoT name:  $(get sni)"
echo "profile:   https://$DOMAIN/$(get dl)/nxd_doh.mobileconfig"
echo "ECS:       $(get ecs)"
IPADDR=$(get ecs | cut -d/ -f1)
GRP=$(pihole-FTL sqlite3 -noheader -list -cmd ".timeout 10000" /etc/pihole/gravity.db "select group_concat(g.name) from client c join client_by_group cg on cg.client_id=c.id join \"group\" g on g.id=cg.group_id where c.ip='$IPADDR';")
echo "group:     ${GRP:-Default}"
