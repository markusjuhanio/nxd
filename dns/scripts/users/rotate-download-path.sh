#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: rotate-download-path.sh <user> <profile>
# Gives the profile a new random profile download path.
set -e
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: rotate-download-path.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: rotate-download-path.sh <user> <profile>}
ROWRE="user=\"$USR\", profile=\"$PROF\""
OLD=$(grep "$ROWRE" $U | grep -oP 'dl="\K[^"]+' || true)
[ -n "$OLD" ] || { echo "profile not found: $USR/$PROF"; exit 1; }
NEW=p-$(openssl rand -hex 8)
cp -p $U $U.bak
sed -i "/$ROWRE/s#dl=\"$OLD\"#dl=\"$NEW\"#" $U
/usr/local/sbin/update-profile.sh "$USR" "$PROF"
rm -rf "/srv/profile/$OLD"
rm -f $U.bak
echo "download path rotated for $USR/$PROF. old link is dead."
