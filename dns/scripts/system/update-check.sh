#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Daily (cron): compares installed Caddy and Pi-hole versions with the latest releases.
# Caddy is built with xcaddy (update-caddy) and Pi-hole has its own updater (pihole -up),
# so apt and unattended-upgrades do not cover them. Result for check in /var/lib/nxd-updates/status:
# TS=<epoch>  UPD=<what has a newer version>  ERR=<what could not be checked>
OUT=/var/lib/nxd-updates
mkdir -p "$OUT"; chmod 755 "$OUT"
UPD=(); ERR=()
cur=$(caddy version 2>/dev/null | awk '{print $1}')
new=$(curl -fsS -m 20 https://api.github.com/repos/caddyserver/caddy/releases/latest 2>/dev/null | grep -oP '"tag_name":\s*"\K[^"]+')
if [ -n "$cur" ] && [ -n "$new" ]; then [ "$cur" = "$new" ] || UPD+=("caddy $cur->$new"); else ERR+=(caddy); fi
# Pi-hole's own update checker keeps installed and latest versions here
V=/etc/pihole/versions
for p in CORE WEB FTL; do
  c=$(sed -n "s/^${p}_VERSION=//p" "$V" 2>/dev/null); g=$(sed -n "s/^GITHUB_${p}_VERSION=//p" "$V" 2>/dev/null)
  if [ -n "$c" ] && [ -n "$g" ]; then [ "$c" = "$g" ] || UPD+=("pihole-${p,,} $c->$g"); else ERR+=("pihole-${p,,}"); fi
done
TMP=$(mktemp "$OUT/.status.XXXXXX")
printf 'TS=%s\nUPD=%s\nERR=%s\n' "$(date +%s)" "${UPD[*]}" "${ERR[*]}" > "$TMP"
chmod 644 "$TMP"; mv "$TMP" "$OUT/status"
