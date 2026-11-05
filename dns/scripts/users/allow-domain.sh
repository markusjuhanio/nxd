#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: allow-domain.sh <user> <profile> <domain> | <user> all <domain> | @<account> <domain>
# Allows a domain for a profile, all of a user's profiles or a whole account.
# Allow applies only to default and ads profiles (it would bypass kids/security protection).
# example.com = the exact name, *.example.com = the name and its subdomains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>"
own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 1 ] || { echo "$USAGE" >&2; exit 1; }
if [ "$LEVEL" = profile ]; then
  case "$PROF" in default|ads) ;; *) echo "allow is only for default and ads profiles (it would bypass $PROF protection)" >&2; exit 1 ;; esac
fi
own_add allow
pihole reloadlists >/dev/null
echo "allowed: $OWN_ARG for $LABEL$([ "$LEVEL" = profile ] || echo ", default and ads profiles")"
