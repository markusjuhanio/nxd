#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-domains.sh <user> <profile|all> | @<account>
# Lists the own allowed and blocked domains of a profile, a user (all) or an account.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
USAGE="usage: show-domains <user> <profile|all>  or  @<account>"
own_args "$USAGE" "$@" || exit 1
[ "$OWN_HAS_DOMAIN" = 0 ] || { echo "$USAGE" >&2; exit 1; }
L=$(own_list)
echo "own domains · $LABEL · $(echo "$L" | grep -c . || true)"
if [ -n "$L" ]; then echo "$L" | sed 's/^/  /'; else echo "  none"; fi
