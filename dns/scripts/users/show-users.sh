#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Lists accounts, users and profiles with ECS addresses and rate limits (no secrets shown).
U=/opt/nxd/dns/data/users.lua
lim() { v=$(/usr/local/sbin/rate-limit.sh "$1" | cut -d' ' -f2-); [ "$v" = "no limit" ] && echo none || echo "$v qps"; }
pa=""; pu=""
grep 'user=' "$U" | while read -r ROW; do
  get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
  echo "$(get acct) $(get user) $(get profile) $(get ecs)"
done | sort -k1,1 -k2,2 -k4,4V | while read -r acct user profile ecs; do
  if [ "$acct" != "$pa" ]; then
    [ -n "$pa" ] && echo
    echo "$acct · shared limit: $(lim "@$acct")"
    pa=$acct; pu=""
  fi
  if [ "$user" != "$pu" ]; then
    echo "  $user · per-profile limit: $(lim "$user")"
    pu=$user
  fi
  printf '    %-9s %s\n' "$profile" "$ecs"
done

