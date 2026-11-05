#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: del-profile.sh <user> <profile>
set -e
U=/opt/nxd/dns/data/users.lua
C=/etc/caddy/Caddyfile
STATEDIR=/opt/nxd/dns/data/profiles
USR=${1:?usage: del-profile.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: del-profile.sh <user> <profile>}
valid_name "$PROF" || exit 1
ROWRE="user=\"$USR\", profile=\"$PROF\""
ROW=$(grep "$ROWRE" $U || true)
[ -n "$ROW" ] || { echo "profile not found: $USR/$PROF"; exit 1; }
get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
DL=$(get dl); SNI=$(get sni); ECS=$(get ecs)
read -r -p "delete $USR/$PROF (ECS $ECS)? (y/n) " ANS
[[ "$ANS" =~ ^[yY]([eE][sS])?$ ]] || { echo "cancelled"; exit 1; }
cp -p $U $U.bak
sed -i "/$ROWRE/d" $U
if ! dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1; then
  cp -p $U.bak $U
  echo "config check failed, old file restored"; exit 1
fi
rm -rf "/srv/profile/$DL" "$STATEDIR/$USR-$PROF.uuid"
/opt/nxd/dns/scripts/lib/pihole-client.sh del "${ECS%/32}"
. /opt/nxd/dns/scripts/lib/stats.inc
stats_drop "$USR" "$PROF"
. /opt/nxd/dns/scripts/lib/own-domains.inc
GROUP="p_${USR}_${PROF}"
if [ "$(own_db "select count(*) from \"group\" where name = '$GROUP';")" = 1 ]; then
  own_drop && pihole reloadlists >/dev/null
fi
rm -f $U.bak
echo "deleted $USR/$PROF."
