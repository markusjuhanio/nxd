#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: deny-domain.sh <user> <profile> <domain>
# Blocks a domain for one profile.
# example.com = the exact name, *.example.com = the name and its subdomains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
own_args "usage: deny-domain <user> <profile> <domain>" "$@" || exit 1
[ $# -eq 3 ] || { echo "usage: deny-domain <user> <profile> <domain>" >&2; exit 1; }
own_add deny
pihole reloadlists >/dev/null
echo "denied: $3 for $USR/$PROF"
