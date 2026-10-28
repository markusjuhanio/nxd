#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: rotate-dot-name.sh <user> <profile>
# Gives the profile a new random DoT name (Android Private DNS must be updated).
set -e
U=/opt/nxd/dns/data/users.lua
C=/etc/caddy/Caddyfile
USR=${1:?usage: rotate-dot-name.sh <user> <profile>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:?usage: rotate-dot-name.sh <user> <profile>}
ROWRE="user=\"$USR\", profile=\"$PROF\""
OLD=$(grep "$ROWRE" $U | grep -oP 'sni="\K[^"]+' || true)
[ -n "$OLD" ] || { echo "profile not found: $USR/$PROF"; exit 1; }
NEW=$(openssl rand -hex 8).$DOMAIN
cp -p $U $U.bak
sed -i "/$ROWRE/s#sni=\"$OLD\"#sni=\"$NEW\"#" $U
if ! dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1; then
  cp -p $U.bak $U
  echo "config check failed, old file restored"; exit 1
fi
rm -f $U.bak
echo "DoT name rotated for $USR/$PROF. show it with: show-profile.sh $USR $PROF"
