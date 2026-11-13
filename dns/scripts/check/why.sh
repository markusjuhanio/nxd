#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: why.sh <user> <profile> <domain>
# Explains a profile's answer for a domain: own rules and blocklists from the Pi-hole API
# (only the profile's groups), SafeSearch, and the live answer through Caddy and dnsdist (DoT).
set -e
U=/opt/nxd/dns/data/users.lua
SAFE=/opt/nxd/dns/data/safesearch.lua
API=http://127.0.0.1:8080/api
PASSFILE=/opt/nxd/dns/data/pihole-api.pass
USAGE="usage: why <user> <profile> <domain>"
USR=${1:?$USAGE}; PROF=${2:?$USAGE}; DOM=${3:?$USAGE}
. /opt/nxd/dns/scripts/lib/resolve-user.inc
USR=$(resolve_user "$USR") || exit 1
valid_name "$PROF" || exit 1
DOM=${DOM,,}; DOM=${DOM%.}
[[ "$DOM" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$ ]] || { echo "invalid domain: $DOM" >&2; exit 1; }
ROW=$(grep "user=\"$USR\", profile=\"$PROF\"" "$U" || true)
[ -n "$ROW" ] || { echo "profile not found: $USR/$PROF" >&2; exit 1; }
get() { echo "$ROW" | grep -oP "$1=\"\K[^\"]+"; }
ECS=$(get ecs); IP=${ECS%/32}; SNI=$(get sni)
[[ "$IP" =~ ^[0-9.]+$ ]] || { echo "bad ECS address for $USR/$PROF" >&2; exit 1; }

# the profile's Pi-hole groups (a profile without a client row is in Default)
DB() { pihole-FTL sqlite3 -noheader -list -cmd ".timeout 10000" /etc/pihole/gravity.db "$1"; }
GIDS=$(DB "select cg.group_id from client c join client_by_group cg on cg.client_id=c.id where c.ip='$IP';" | paste -sd, -)
GNAMES=$(DB "select group_concat(g.name, ', ') from client c join client_by_group cg on cg.client_id=c.id join \"group\" g on g.id=cg.group_id where c.ip='$IP';")
[ -n "$GIDS" ] || { GIDS=0; GNAMES=Default; }

# own rules and blocklists that match the domain, limited to the profile's groups
PW=$(cat "$PASSFILE")
SID=$(PW="$PW" jq -nc '{password: $ENV.PW}' \
  | curl -s -X POST "$API/auth" -H 'Content-Type: application/json' -d @- \
  | jq -r '.session.sid // empty')
unset PW
[ -n "$SID" ] || { echo "Pi-hole API login failed" >&2; exit 1; }
trap 'curl -s -o /dev/null -X DELETE -H "sid: $SID" "$API/auth"' EXIT
S=$(curl -s -H "sid: $SID" "$API/search/$DOM?partial=false")
pick() {
  echo "$S" | jq -r --argjson g "[$GIDS]" "$1" | awk 'NF { n++; if (n <= 2) s = s (n > 1 ? ", " : "") $0 } END { if (n > 2) s = s " (+" n - 2 ")"; print (n ? s : "-") }'
}
OWN_ALLOW=$(pick '.search.domains[] | select(.enabled and .type == "allow" and any(.groups[]; IN($g[]))) | "\(.kind) \(.domain)"')
OWN_DENY=$(pick '.search.domains[] | select(.enabled and .type == "deny" and any(.groups[]; IN($g[]))) | "\(.kind) \(.domain)"')
LISTS=$(pick '.search.gravity[] | select(.enabled and .type == "block" and any(.groups[]; IN($g[]))) | .address | sub("^[a-z]+://"; "") | split("/") | if length > 1 then .[-1] else .[0] end')
LIST_ALLOW=$(pick '.search.gravity[] | select(.enabled and .type == "allow" and any(.groups[]; IN($g[]))) | .address | sub("^[a-z]+://"; "") | split("/") | if length > 1 then .[-1] else .[0] end')

# live answer through Caddy and dnsdist with the profile's DoT name (counts as one query in the profile's stats)
LIVE=$(dig +tls +tls-hostname="$SNI" @127.0.0.1 -p 853 +short +time=3 +tries=1 "$DOM" A 2>/dev/null | tail -n 1 || true)
SS=-
if [ "$PROF" = kids ] && [ -n "$LIVE" ] && tr -c '0-9a-f.:\n' '\n' < "$SAFE" 2>/dev/null | grep -qxF "$LIVE"; then SS="yes (answered by dnsdist)"; fi

if [ -z "$LIVE" ]; then ANSWER="no answer"; REASON="no address (name does not exist, or the query failed)"
elif [ "$SS" != - ]; then ANSWER=$LIVE; REASON="SafeSearch"
elif [ "$LIVE" = 0.0.0.0 ]; then
  ANSWER="0.0.0.0 (blocked)"
  if [ "$OWN_DENY" != - ]; then REASON="own deny rule"
  elif [ "$LISTS" != - ]; then REASON="blocklist"
  else REASON="blocked, cause not found in Pi-hole"; fi
else
  ANSWER=$LIVE
  if [ "$OWN_ALLOW" != - ] || [ "$LIST_ALLOW" != - ]; then REASON="allowed by an allow rule"
  else REASON="allowed (no rule matches)"; fi
fi

row() { printf "  %-10s · %s\n" "$1" "$2"; }
echo "why $USR/$PROF $DOM"
row group "$GNAMES"
row "own allow" "$OWN_ALLOW"
row "own deny" "$OWN_DENY"
row lists "$LISTS"
[ "$LIST_ALLOW" = - ] || row "list allow" "$LIST_ALLOW"
row safesearch "$SS"
row answer "$ANSWER"
row reason "$REASON"
