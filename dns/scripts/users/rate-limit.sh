#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: rate-limit.sh [user|@account|ip] [qps]
#   no arguments  : show all limits
#   user          : show the limit of one user
#   user qps      : set the limit (queries/s per profile, 0 = no limit)
#   @account qps  : set a limit shared by all profiles of an account (0 = no limit)
#   ip qps        : set the per-IP limit for DoH (0 = off)
F=/opt/nxd/dns/data/limits.lua
U=/opt/nxd/dns/data/users.lua
A=/opt/nxd/dns/data/accounts.lua
USR=$1; Q=$2
case "$USR" in ""|ip|@*) ;; *) . /opt/nxd/dns/scripts/lib/resolve-user.inc; USR=$(resolve_user "$USR") || exit 1 ;; esac
[ -z "$USR" ] || [[ "$USR" =~ ^@?[a-z0-9_]+$ ]] || { echo "name must be a-z0-9 (account: @name)" >&2; exit 1; }
[ -z "$Q" ] || [[ "$Q" =~ ^[0-9]+$ ]] || { echo "limit must be a number" >&2; exit 1; }
[ "$USR" = ip ] && USR=_ip
declare -A L
if [ -r "$F" ]; then
  while read -r k v; do L[$k]=$v; done < <(sed -n \
    -e 's/^ *\([a-z0-9_]*\) *= *\([0-9]*\),.*/\1 \2/p' \
    -e 's/^ *\["\(@[a-z0-9]*\)"\] *= *\([0-9]*\),.*/\1 \2/p' "$F")
fi
if [ -z "$Q" ]; then
  if [ -z "$USR" ]; then
    if [ "${#L[@]}" -eq 0 ]; then echo "no limits set"; exit 0; fi
    for k in $(printf '%s\n' "${!L[@]}" | sort); do echo "${k/#_ip/ip} ${L[$k]} qps"; done
  else
    echo "${USR/#_ip/ip} ${L[$USR]:-no limit}"
  fi
  exit 0
fi
if [ "$Q" -gt 0 ] && [ "$USR" != _ip ]; then
  if [[ "$USR" == @* ]]; then
    grep -q "id=\"${USR#@}\"" "$A" 2>/dev/null || { echo "no such account: ${USR#@}" >&2; exit 1; }
  else
    grep -q "user=\"$USR\"" "$U" || { echo "no such user: $USR" >&2; exit 1; }
  fi
fi
cp "$F" "$F.bak" 2>/dev/null
if [ "$Q" -eq 0 ] && [ "$USR" != _ip ]; then unset "L[$USR]"; else L[$USR]=$Q; fi
TMP=$(mktemp)
{
  echo "return {"
  for k in $(printf '%s\n' "${!L[@]}" | sort); do
    [ -n "$k" ] || continue
    if [[ "$k" == @* ]]; then echo "  [\"$k\"] = ${L[$k]},"; else echo "  $k = ${L[$k]},"; fi
  done
  echo "}"
} > "$TMP"
install -m 640 -o root -g _dnsdist "$TMP" "$F"
rm -f "$TMP"
if ! sudo -u _dnsdist dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1; then
  [ -f "$F.bak" ] && install -m 640 -o root -g _dnsdist "$F.bak" "$F"
  echo "config check failed, old limits restored" >&2; exit 1
fi
rm -f "$F.bak"
[ "$USR" = _ip ] && systemctl restart dnsdist
if [ "$USR" = _ip ]; then echo "per-IP limit: $Q qps (0 = off)"
elif [ "$Q" -eq 0 ]; then echo "limit removed from $USR"
elif [[ "$USR" == @* ]]; then echo "limit for account ${USR#@}: $Q qps shared by all its profiles"
else echo "limit for $USR: $Q qps per profile"; fi
