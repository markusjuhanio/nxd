#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: add-user.sh <id> [qps]   or   add-user.sh <account> <name> [qps]
# Creates user <account>_<name> with two profiles: all (all lists) and none (no lists).
# Optional qps sets the rate limit per profile (default 40, 0 = no limit).
set -e
USAGE="usage: add-user.sh <id> [qps]  or  add-user.sh <account> <name> [qps]"
if [[ "${1:?$USAGE}" == *_* ]]; then
  ACCT=${1%%_*}; NAME=${1#*_}; QPS=${2:-40}
else
  ACCT=$1; NAME=${2:?$USAGE}; QPS=${3:-40}
fi
[[ "$NAME" =~ ^[a-z][a-z0-9]{0,15}$ ]] || { echo "name: a-z and 0-9, start with a letter, max 16 chars" >&2; exit 1; }
[ -z "$QPS" ] || [[ "$QPS" =~ ^[0-9]+$ ]] || { echo "limit must be a number" >&2; exit 1; }
A=/opt/nxd/dns/data/accounts.lua
U=/opt/nxd/dns/data/users.lua
ROW=$(grep "id=\"$ACCT\"" "$A" 2>/dev/null || true)
[ -n "$ROW" ] || { echo "unknown account: $ACCT" >&2; exit 1; }
MU=$(echo "$ROW" | grep -oP 'max_users=\K[0-9]+')
MP=$(echo "$ROW" | grep -oP 'max_profiles=\K[0-9]+')
NU=$(grep "acct=\"$ACCT\"" "$U" | grep -oP 'user="\K[^"]+' | sort -u | grep -c . || true)
NP=$(grep -c "acct=\"$ACCT\"" "$U" || true)
[ "$NU" -lt "$MU" ] || { echo "user limit reached for $ACCT ($NU/$MU)" >&2; exit 1; }
[ $((NP + 2)) -le "$MP" ] || { echo "profile limit reached for $ACCT ($NP/$MP)" >&2; exit 1; }
USR=${ACCT}_$NAME
if grep -q "user=\"$USR\"" "$U"; then
  echo "user already exists: $USR" >&2; exit 1
fi
for n in default none; do
  /usr/local/sbin/add-profile.sh "$USR" "$n" "$ACCT" | head -n 4
done
if [ -n "$QPS" ] && [ "$QPS" -gt 0 ]; then
  /usr/local/sbin/rate-limit.sh "$USR" "$QPS"
fi
echo "show links: show-profile $USR default"

