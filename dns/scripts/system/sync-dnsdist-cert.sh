#!/bin/bash
. /opt/nxd/dns/config.env; export DOMAIN
# Copies the Caddy wildcard certificate to dnsdist and restarts dnsdist.
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
set -e
SRC=/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/wildcard_.$DOMAIN/wildcard_.$DOMAIN
DST=/etc/dnsdist/tls
mkdir -p $DST
chown root:_dnsdist $DST; chmod 750 $DST
install -o root -g _dnsdist -m 640 $SRC.crt $DST/wildcard.crt
install -o root -g _dnsdist -m 640 $SRC.key $DST/wildcard.key
systemctl restart dnsdist
echo "dnsdist certificate synced and dnsdist restarted"
