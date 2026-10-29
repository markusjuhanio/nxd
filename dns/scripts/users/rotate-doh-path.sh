#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: rotate-doh-path.sh <user> <profile>
# Gives the profile a new random DoH path. The profile must be installed again.
set -e
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: rotate-doh-path.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: rotate-doh-path.sh <user> <profile>}
valid_name "$PROF" || exit 1
ROWRE="user=\"$USR\", profile=\"$PROF\""
OLD=$(grep "$ROWRE" $U | grep -oP 'path="/\K[^"]+' || true)
[ -n "$OLD" ] || { echo "profile not found: $USR/$PROF"; exit 1; }
NEW=dns-$(openssl rand -hex 8)
cp -p $U $U.bak
sed -i "/$ROWRE/s#path=\"/$OLD\"#path=\"/$NEW\"#" $U
if ! dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1; then
  cp -p $U.bak $U; echo "config check failed, old file restored"; exit 1
fi
/usr/local/sbin/update-profile.sh "$USR" "$PROF"
rm -f $U.bak
echo "DoH path rotated for $USR/$PROF. install the profile again."
