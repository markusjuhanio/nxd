#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Re-sign the profile of every user listed in users.lua
while read -r acc usr; do
  /usr/local/sbin/update-profile.sh "$acc" "$usr"
done < <(grep -oP 'user="\K[^"]+", profile="[^"]+' /opt/nxd/dns/data/users.lua | sed 's/", profile="/ /')
