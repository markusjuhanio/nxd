#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: debug-log.sh <user>
# Shows the user's debug log live (time, profile, type, name, result); Ctrl+C stops.
set -e
USR=${1:?usage: debug-log <user>}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
NOW=$(date +%s)
EXP=$(grep -oP "^\s*\[\"$USR\"\] = \K[0-9]+" /opt/nxd/dns/data/debug.lua 2>/dev/null || true)
if [ -z "$EXP" ] || [ "$EXP" -le "$NOW" ]; then
  echo "debug is not on for $USR (start: debug-user $USR [minutes])" >&2; exit 1
fi
echo "debug log · $USR · until $(date -d @"$EXP" +%H:%M) · ctrl+c to stop"
exec tail -n 50 -F "/run/nxd-debug/$USR.log" 2>/dev/null
