#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Adds a profile to a user: DoH path, DoT name, download path and ECS address.
# Usage: add-profile.sh <user> [profile] [account]
# Account is required only when the user does not exist yet.
set -eE

USR=${1:?usage: add-profile.sh <user> [profile] [account]}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
PROF=${2:-default}
USERS=/opt/nxd/dns/data/users.lua
ACCOUNTS=/opt/nxd/dns/data/accounts.lua

[[ "$USR" =~ ^[a-z0-9_]+$ && "$PROF" =~ ^[a-z0-9]+$ ]] \
  || { echo "use only a-z and 0-9 in names" >&2; exit 1; }
[ "$PROF" != all ] || { echo "\"all\" is reserved (user-level own domains)" >&2; exit 1; }
if grep -q "user=\"$USR\", profile=\"$PROF\"" "$USERS"; then
  echo "profile $PROF already exists" >&2; exit 1
fi

# Account: taken from the user's existing rows, required for a new user
ACCT=$(grep "user=\"$USR\"" "$USERS" | grep -oP 'acct="\K[^"]+' | head -n1 || true)
if [ -z "$ACCT" ]; then
  ACCT=${3:-}
  [ -n "$ACCT" ] || { echo "new user: give the account as third argument" >&2; exit 1; }
elif [ -n "${3:-}" ] && [ "$3" != "$ACCT" ]; then
  echo "user $USR belongs to account $ACCT" >&2; exit 1
fi
ROW=$(grep "id=\"$ACCT\"" "$ACCOUNTS" 2>/dev/null || true)
[ -n "$ROW" ] || { echo "unknown account: $ACCT" >&2; exit 1; }
MP=$(echo "$ROW" | grep -oP 'max_profiles=\K[0-9]+')
NP=$(grep -c "acct=\"$ACCT\"" "$USERS" || true)
[ "$NP" -lt "$MP" ] || { echo "profile limit reached for $ACCT ($NP/$MP)" >&2; exit 1; }

# ECS address: 10.X.Y.Z, user number n = (X-200)*254 + Y
# X = 200..232, Y = 1..254 (up to 8382 users), Z = profile 1..254
USR_ECS=$(grep "user=\"$USR\"" "$USERS" | grep -oP 'ecs="10\.\K[0-9]+\.[0-9]+' | head -n1 || true)
if [ -z "$USR_ECS" ]; then
  MAXN=$(grep -oP 'ecs="10\.\K[0-9]+\.[0-9]+' "$USERS" | awk -F. '{print ($1-200)*254+$2}' | sort -n | tail -n1 || true)
  N=$(( ${MAXN:-0} + 1 ))
  [ "$N" -le $(( 33*254 )) ] || { echo "out of users" >&2; exit 1; }
  USR_ECS="$(( 200 + (N-1)/254 )).$(( 1 + (N-1)%254 ))"
fi
MAXU=$(grep -oP "ecs=\"10\.${USR_ECS}\.\K[0-9]+" "$USERS" | sort -n | tail -n1 || true)
USER_OCTET=$(( ${MAXU:-0} + 1 ))
[ "$USER_OCTET" -le 254 ] || { echo "out of addresses for this user" >&2; exit 1; }
ECS="10.${USR_ECS}.${USER_OCTET}/32"

DOHPATH="dns-$(openssl rand -hex 8)"
SNIHOST="$(openssl rand -hex 8).$DOMAIN"
DL="p-$(openssl rand -hex 8)"

TMP=$(mktemp -d)
cp "$USERS" "$TMP/users.lua"
restore() { cp "$TMP/users.lua" "$USERS"; }
trap 'echo "failed, restoring old files" >&2; restore' ERR

# users.lua: add row before the closing brace
sed -i "\$i\\  { user=\"$USR\", profile=\"$PROF\", dl=\"$DL\", path=\"/$DOHPATH\", sni=\"$SNIHOST\", ecs=\"$ECS\", acct=\"$ACCT\" }," "$USERS"

dnsdist --check-config -C /etc/dnsdist/dnsdist.conf >/dev/null 2>&1

# dnsdist re-reads users.lua by itself (within 3 s)
sleep 4
/usr/local/sbin/update-profile.sh "$USR" "$PROF" >/dev/null

CODE=$(curl -s -o /dev/null -w "%{http_code}" --resolve $DOMAIN:443:127.0.0.1 \
  "https://$DOMAIN/${DOHPATH}?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE")
DOT=$(dig +tls +tls-hostname="$SNIHOST" @127.0.0.1 -p 853 +short example.com | head -n1 || true)
rm -rf "$TMP"
trap - ERR
case "$PROF" in
  default) GRP=Default ;;
  ads|security|kids|none) GRP=$PROF ;;
  *) GRP=none ;;
esac
/opt/nxd/dns/scripts/lib/pihole-client.sh add "${ECS%/32}" "$GRP" "$USR/$PROF"
# join the user's and account's own-domain groups, if they exist
. /opt/nxd/dns/scripts/lib/own-domains.inc
[ "$(own_link_profile "$USR" "$PROF")" = 0 ] || pihole reloadlists >/dev/null

echo "profile $PROF added to user $USR (ECS $ECS)"
echo "Pi-hole group: $GRP"
echo "DoH test: HTTP $CODE (expected 200)"
echo "DoT test: ${DOT:-FAIL}"
echo "DoH:     https://$DOMAIN/$DOHPATH"
echo "DoT:     $SNIHOST"
echo "profile: https://$DOMAIN/$DL/nxd_doh.mobileconfig"

