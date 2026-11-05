#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: debug-user.sh <user> [minutes|off]
# Logs one user's DNS queries (all profiles) to RAM for a limited time: default 15 min, max 60.
# dnsdist writes /run/nxd-debug/<user>.log and deletes it when the time is up; off ends it now.
set -e
F=/opt/nxd/dns/data/debug.lua
D=/run/nxd-debug
USAGE="usage: debug-user <user> [minutes|off]"
USR=${1:?$USAGE}
ARG=${2:-15}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
grep -q "user=\"$USR\"" /opt/nxd/dns/data/users.lua || { echo "user not found: $USR" >&2; exit 1; }
# the public profiles are shared by everyone; the public page promises that looked-up names are not stored
[ "$USR" != nxd_public ] || { echo "debug mode is not allowed for nxd_public (shared public profiles)" >&2; exit 1; }
NOW=$(date +%s)
EXP=
if [ "$ARG" != off ]; then
  [[ "$ARG" =~ ^[0-9]+$ ]] && [ "$ARG" -ge 1 ] && [ "$ARG" -le 60 ] || { echo "minutes must be 1-60, or off" >&2; exit 1; }
  EXP=$(( NOW + ARG * 60 ))
fi
# rewrite the file: keep other users' running modes, drop expired ones
TMP=$(mktemp)
{
  echo "return {"
  if [ -r "$F" ]; then
    grep -oP '^\s*\["\K[a-z0-9_]+"\] = [0-9]+' "$F" | while IFS='"' read -r u rest; do
      e=${rest//[^0-9]/}
      if [ "$u" != "$USR" ] && [ "$e" -gt "$NOW" ]; then echo "  [\"$u\"] = $e,"; fi
    done
  fi
  if [ -n "$EXP" ]; then echo "  [\"$USR\"] = $EXP,"; fi
  echo "}"
} > "$TMP"
install -m 640 -o root -g _dnsdist "$TMP" "$F"
rm -f "$TMP"
# dnsdist re-reads the file within 3 s
if [ -z "$EXP" ]; then
  rm -f "$D/$USR.log"
  echo "debug off: $USR, log deleted"
else
  echo "debug on: $USR until $(date -d @"$EXP" +%H:%M) (view: debug-log $USR)"
fi
