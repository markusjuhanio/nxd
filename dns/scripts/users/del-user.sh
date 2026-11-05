#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: del-user.sh <id>
# Deletes every profile of the user.
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: del-user.sh <id>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROFS=$(grep -oP "user=\"$USR\", profile=\"\K[^\"]+" $U || true)
[ -n "$PROFS" ] || { echo "user not found: $USR (use the full id, e.g. nxd_public)"; exit 1; }
echo "profiles in $USR: $(echo $PROFS)"
read -r -p "delete the whole user $USR? (y/n) " ANS
[[ "$ANS" =~ ^[yY]([eE][sS])?$ ]] || { echo "cancelled"; exit 1; }
for n in $PROFS; do
  echo yes | /usr/local/sbin/del-profile.sh "$USR" "$n" || { echo "stopped: could not delete $n"; exit 1; }
done
if grep -q "^ *$USR = " /opt/nxd/dns/data/limits.lua 2>/dev/null; then /usr/local/sbin/rate-limit.sh "$USR" 0 >/dev/null; fi
# user-level own domains (groups ua_/ud_)
. /opt/nxd/dns/scripts/lib/own-domains.inc
LEVEL=user
if own_has_groups; then own_drop && pihole reloadlists >/dev/null; fi
echo "user $USR deleted."
