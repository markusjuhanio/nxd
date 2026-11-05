#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: allow-domain.sh <user> <profile> <domain> | <user> all <domain> | @<account> <domain>
# Allows a domain for a profile, all of a user's profiles or a whole account.
# On a kids or security profile the allow bypasses that protection for the name, so it asks first
# (meant for fixing false positives). At user and account level allows apply to default and ads only.
# example.com = the exact name, *.example.com = the name and its subdomains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>"
own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 1 ] || { echo "$USAGE" >&2; exit 1; }
if [ "$LEVEL" = profile ] && { [ "$PROF" = kids ] || [ "$PROF" = security ]; }; then
  read -r -p "allowing $OWN_ARG bypasses $PROF protection for this name on $USR/$PROF. continue? (y/n) " ANS
  [[ "$ANS" =~ ^[yY]([eE][sS])?$ ]] || { echo "cancelled"; exit 1; }
fi
own_add allow
pihole reloadlists >/dev/null
case "$LEVEL" in
  profile) echo "allowed: $OWN_ARG for $LABEL" ;;
  user) echo "allowed: $OWN_ARG for $USR (default and ads profiles)" ;;
  account) echo "allowed: $OWN_ARG for $LABEL (default and ads profiles)" ;;
esac
