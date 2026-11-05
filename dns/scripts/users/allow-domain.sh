#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: allow-domain.sh <user> <profile> <domain>
# Allows a domain for one profile; only default and ads profiles.
# example.com = the exact name, *.example.com = the name and its subdomains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
own_args "usage: allow-domain <user> <profile> <domain>" "$@" || exit 1
[ $# -eq 3 ] || { echo "usage: allow-domain <user> <profile> <domain>" >&2; exit 1; }
case "$PROF" in default|ads) ;; *) echo "allow is only for default and ads profiles (it would bypass $PROF protection)" >&2; exit 1 ;; esac
own_add allow
pihole reloadlists >/dev/null
echo "allowed: $3 for $USR/$PROF"
