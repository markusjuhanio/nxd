#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: deny-domain.sh <user> <profile> <domain> | <user> all <domain> | @<account> <domain>
# Blocks a domain for a profile, all of a user's profiles or a whole account.
# example.com = the exact name, *.example.com = the name and its subdomains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: deny-domain <user> <profile|all> <domain>  or  @<account> <domain>"
own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 1 ] || { echo "$USAGE" >&2; exit 1; }
own_add deny
pihole reloadlists >/dev/null
echo "denied: $OWN_ARG for $LABEL"
