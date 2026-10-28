#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-account.sh <account>
# Shows one account: contact, usage, limits, and its users with profiles.
A=/opt/nxd/dns/data/accounts.lua
U=/opt/nxd/dns/data/users.lua
ACCT=${1:?usage: show-account.sh <account>}
[[ "$ACCT" =~ ^[a-z0-9]+$ ]] || { echo "account must be a-z0-9" >&2; exit 1; }
row=$(grep "id=\"$ACCT\"" "$A" 2>/dev/null || true)
[ -n "$row" ] || { echo "unknown account: $ACCT" >&2; exit 1; }
lim() { v=$(/usr/local/sbin/rate-limit.sh "$1" | cut -d' ' -f2-); [ "$v" = "no limit" ] && echo none || echo "$v qps"; }
c=$(echo "$row" | grep -oP 'contact="\K[^"]+')
mu=$(echo "$row" | grep -oP 'max_users=\K[0-9]+')
mp=$(echo "$row" | grep -oP 'max_profiles=\K[0-9]+')
rows=$(grep "acct=\"$ACCT\"" "$U" || true)
nu=$(echo "$rows" | grep -oP 'user="\K[^"]+' | sort -u | grep -c . || true)
np=$(echo "$rows" | grep -c . || true)
echo "account: $ACCT"
echo "  $c"
echo "users $nu/$mu · profiles $np/$mp · shared limit: $(lim "@$ACCT")"
[ -n "$rows" ] || { echo; echo "no users"; exit 0; }
pu=""
echo "$rows" | while read -r ROW; do
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  echo "$(get user) $(get profile) $(get ecs)"
done | sort -k1,1 -k3,3V | while read -r user profile ecs; do
  if [ "$user" != "$pu" ]; then
    echo
    echo "$user · per-profile limit: $(lim "$user")"
    pu=$user
  fi
  printf '  %-9s %s\n' "$profile" "$ecs"
done

