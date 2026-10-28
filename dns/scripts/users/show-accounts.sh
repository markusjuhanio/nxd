#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-accounts.sh
# Lists accounts with users and profiles used / allowed and the shared qps limit.
# The contact is shown on its own line so rows fit a phone terminal.
A=/opt/nxd/dns/data/accounts.lua
U=/opt/nxd/dns/data/users.lua
[ -f "$A" ] || { echo "no accounts"; exit 0; }
printf '%-9s %-6s %-9s %s\n' ACCOUNT USERS PROFILES QPS
grep -oP '\{ id="\K[^"]+' "$A" | while read -r id; do
  row=$(grep "id=\"$id\"" "$A")
  c=$(echo "$row" | grep -oP 'contact="\K[^"]+')
  mu=$(echo "$row" | grep -oP 'max_users=\K[0-9]+')
  mp=$(echo "$row" | grep -oP 'max_profiles=\K[0-9]+')
  rows=$(grep "acct=\"$id\"" "$U" || true)
  nu=$(echo "$rows" | grep -oP 'user="\K[^"]+' | sort -u | grep -c . || true)
  np=$(echo "$rows" | grep -c . || true)
  lim=$(/usr/local/sbin/rate-limit.sh "@$id" | cut -d' ' -f2-)
  [ "$lim" = "no limit" ] && lim="-"
  printf '%-9s %-6s %-9s %s\n' "$id" "$nu/$mu" "$np/$mp" "$lim"
  printf '  %s\n' "$c"
done

