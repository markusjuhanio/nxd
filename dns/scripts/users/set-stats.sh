#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: set-stats.sh <user> on|off
# Turns a user's daily usage counts on or off; off also deletes the stored counts.
set -e
U=/opt/nxd/dns/data/users.lua
USR=${1:?usage: set-stats.sh <user> on|off}
MODE=${2:?usage: set-stats.sh <user> on|off}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
[[ "$MODE" == on || "$MODE" == off ]] || { echo "use on or off" >&2; exit 1; }
grep -q "user=\"$USR\"" "$U" || { echo "user not found: $USR" >&2; exit 1; }
sed -i "/user=\"$USR\"/s/, stats=false//g" "$U"
if [ "$MODE" = off ]; then
  sed -i "/user=\"$USR\"/s/ }/, stats=false }/" "$U"
  . /opt/nxd/dns/scripts/lib/stats.inc
  stats_drop "$USR"
fi
# dnsdist re-reads users.lua by itself (within 3 s)
echo "stats for $USR: $MODE"
