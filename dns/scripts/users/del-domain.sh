#!/bin/bash
[ "$EUID" -eq 0 ] || exec sudo "$0" "$@"
# Usage: del-domain.sh <user> <profile> <domain>
# Removes the profile's own allow and deny for the domain (same form as when added: name or *.name).
set -e
. /opt/nxd/dns/scripts/lib/own-domains.inc
own_args "usage: del-domain <user> <profile> <domain>" "$@" || exit 1
[ $# -eq 3 ] || { echo "usage: del-domain <user> <profile> <domain>" >&2; exit 1; }
own_del || { echo "no own rule for $3 in $USR/$PROF (see show-domains)" >&2; exit 1; }
pihole reloadlists >/dev/null
echo "removed: $3 from $USR/$PROF"
