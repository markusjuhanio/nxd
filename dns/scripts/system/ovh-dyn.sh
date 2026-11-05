#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# update the ovh dynhost record (dns.nxd.fi) with the current public ip.
. /etc/ovh-dynhost.env
HOST=dns.nxd.fi
RES=$(printf 'user = "%s:%s"\n' "$DYNHOST_LOGIN" "$DYNHOST_PASSWORD" | curl -s -m 20 -K - "https://www.ovh.com/nic/update?system=dyndns&hostname=${HOST}")
RC=$?
echo "$RES" > /var/log/ovh-dyn.log
# on failure, tell an outage at the ISP from a local fault:
# curl exit code (6 = name not resolved, 7 = no connection, 28 = timeout), router, internet by IP, name lookup
ok() { "$@" >/dev/null 2>&1 && echo ok || echo fail; }
case "$RES" in
  nochg*) ;;
  good*) logger -t ovh-dyn "$RES" ;;
  *)
    GW=$(ip route | awk '/^default/ { print $3; exit }')
    logger -t ovh-dyn "${RES:-no response} · curl $RC · router $(ok ping -c1 -W3 "$GW") · internet $(ok ping -c1 -W3 1.1.1.1) · dns $(ok getent hosts www.ovh.com)"
    ;;
esac
case "$RES" in
  good*|nochg*) [ -t 1 ] && echo "ovh dynhost ok: $RES" ;;
  *) echo "ovh dynhost failed: ${RES:-no response}" >&2; exit 1 ;;
esac
exit 0

