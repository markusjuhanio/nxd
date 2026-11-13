#!/bin/bash
# Usage: pihole-client.sh add <ip> <group> <comment>
#        pihole-client.sh del <ip>
# Adds/removes a Pi-hole client (by ECS address) with its group, via the Pi-hole API.
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
set -e
API=http://127.0.0.1:8080/api
PASSFILE=/opt/nxd/dns/data/pihole-api.pass
CMD=${1:?usage: pihole-client.sh add <ip> <group> <comment> | del <ip>}
IP=${2:?missing ip}
[[ "$IP" =~ ^[0-9.]+$ ]] || { echo "bad ip" >&2; exit 1; }

PW=$(cat "$PASSFILE")
SID=$(PW="$PW" jq -nc '{password: $ENV.PW}' \
  | curl -s -X POST "$API/auth" -H 'Content-Type: application/json' -d @- \
  | jq -r '.session.sid // empty')
unset PW
[ -n "$SID" ] || { echo "Pi-hole API login failed" >&2; exit 1; }
trap 'curl -s -o /dev/null -X DELETE -H "sid: $SID" "$API/auth"' EXIT

case "$CMD" in
  add)
    GROUP=${3:?missing group}
    COMMENT=${4:-}
    [[ "$GROUP" =~ ^[A-Za-z0-9-]+$ ]] || { echo "bad group" >&2; exit 1; }
    GID=$(curl -s -H "sid: $SID" "$API/groups" \
      | jq -r --arg g "$GROUP" '.groups[] | select(.name==$g) | .id')
    [ -n "$GID" ] || { echo "group not found: $GROUP" >&2; exit 1; }
    curl -s -o /dev/null -X DELETE -H "sid: $SID" "$API/clients/$IP" || true
    CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "sid: $SID" \
      -H 'Content-Type: application/json' "$API/clients" \
      -d "$(jq -n --arg c "$IP" --arg m "$COMMENT" --argjson g "$GID" \
        '{client:$c, name:$m, comment:$m, groups:[$g]}')")
    { [ "$CODE" = 201 ] || [ "$CODE" = 200 ]; } \
      || { echo "Pi-hole API error (HTTP $CODE)" >&2; exit 1; }
    ;;
  del)
    curl -s -o /dev/null -X DELETE -H "sid: $SID" "$API/clients/$IP" || true
    ;;
  *) echo "unknown command" >&2; exit 1 ;;
esac
