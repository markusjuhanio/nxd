#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# update the ovh dynhost record (dns.nxd.fi) with the current public ip.
. /etc/ovh-dynhost.env
HOST=dns.nxd.fi
RES=$(printf 'user = "%s:%s"\n' "$DYNHOST_LOGIN" "$DYNHOST_PASSWORD" | curl -s -m 20 -K - "https://www.ovh.com/nic/update?system=dyndns&hostname=${HOST}")
echo "$RES" > /var/log/ovh-dyn.log
case "$RES" in nochg*) ;; *) logger -t ovh-dyn "${RES:-no response}" ;; esac
case "$RES" in
  good*|nochg*) [ -t 1 ] && echo "ovh dynhost ok: $RES" ;;
  *) echo "ovh dynhost failed: ${RES:-no response}" >&2; exit 1 ;;
esac
exit 0

