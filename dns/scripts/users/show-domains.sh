#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: show-domains.sh <user> <profile>
# Lists the profile's own allowed and blocked domains.
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
own_args "usage: show-domains <user> <profile>" "$@" || exit 1
L=$(own_list)
echo "own domains · $USR/$PROF · $(echo "$L" | grep -c . || true)/$OWN_MAX"
if [ -n "$L" ]; then echo "$L" | sed 's/^/  /'; else echo "  none"; fi
